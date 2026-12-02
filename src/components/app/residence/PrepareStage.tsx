"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Button, ButtonLink, Pill } from "@/components/ui";
import { askMila } from "@/components/app/assistant/MilaProvider";
import { CheckSheet } from "./CheckSheet";
import type { CaseSnapshot } from "@/lib/case/types";
import { warsawToday } from "@/lib/case/next-step";
import { checklist, GROUP_ORDER, type CheckItem } from "@/lib/residence/checklist";
import { daysToFile, fileByDate, startByDate } from "@/lib/residence/dates";
import { caseFees, FEE_ACCOUNTS, VOIVODESHIP_INFO } from "@/lib/residence/model";
import { useT } from "@/lib/i18n/client";
import { Block, StatusLine } from "@/components/residence/parts";
import { shortDate } from "./format";
import { useResidence } from "./useResidence";

/* Stage 1 · Prepare: the ground-specific checklist, ticks saved to the case, fees as two transfers per person. */

function FeeAccount({ c, item }: { c: CaseSnapshot; item: CheckItem }) {
  const t = useT("residence");
  const region = c.profile.voivodeship;
  const acc = region ? FEE_ACCOUNTS[region] : undefined;
  const kind = item.id.startsWith("fee_stamp") ? "stamp" : "card";
  if (!acc) return <span className="rs-account">{t("feeAccountElsewhere")}</span>;
  return (
    <span className="rs-account">
      <span>{acc[kind].to}</span>
      <code>{acc[kind].account}</code>
    </span>
  );
}

function useItemText(c: CaseSnapshot) {
  const t = useT("residence");
  const region = c.profile.voivodeship ? VOIVODESHIP_INFO[c.profile.voivodeship] : null;
  return (item: CheckItem) => {
    const vars = { ...item.vars, seat: region?.seat ?? t("yourCity"), office: region?.office ?? t("yourVoivodeOffice") };
    return { vars, title: t(`check_${item.key}`, vars), sub: t(`check_${item.key}Sub`, vars) };
  };
}

/* A tap opens the item's explanation (CheckSheet); ticking is the sheet's own button, never a tap on the list. */
function Row({ c, item, onOpen }: { c: CaseSnapshot; item: CheckItem; onOpen: () => void }) {
  const t = useT("residence");
  const { title, sub } = useItemText(c)(item);
  return (
    <li className={`rs-check-row${item.done ? " is-done" : ""}`}>
      <button type="button" className="rs-check-open" aria-label={t("openItem", { title })} onClick={onOpen}>
        <span className="rs-check-mark" aria-hidden="true"><Icon name="check" size={15} /></span>
        <span className="rp-check-main">
          <b>{title}</b>
          <span>{item.auto ? t("autoTicked") : sub}</span>
          {item.group === "fees" && <FeeAccount c={c} item={item} />}
          {item.group === "fees" && item.id.endsWith("_me") && c.profile.employerPays === "yes" && <span>{t("paysYesSub")}</span>}
        </span>
      </button>
      <span className="rs-check-end">
        {item.href && !item.done && <ButtonLink href={item.href} size="sm" variant="secondary" icon="camera">{t("checkPhoto")}</ButtonLink>}
        {item.id === "annex" && !item.done && <Pill tone="warn">{t("waitingOnEmployer")}</Pill>}
        <span className="rs-check-chev" aria-hidden="true"><Icon name="chevron" size={16} /></span>
      </span>
    </li>
  );
}

export function PrepareStage({ c }: { c: CaseSnapshot }) {
  const t = useT("residence");
  const { act, busy } = useResidence();
  const router = useRouter();
  const tp = useT("prepare");
  const fees = caseFees(c.profile);
  const unquoted = fees.people.filter(person => !person.fee);
  const items = checklist(c, fees);
  const done = items.filter((i) => i.done).length;
  const text = useItemText(c);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((i) => i.id === openId) ?? null;
  const openText = open ? text(open) : null;
  const askList = () => {
    const names = (rows: CheckItem[]) => rows.map((i) => text(i).title).join("; ") || t("listNone");
    askMila(t("askListDraft", { ready: names(items.filter((i) => i.done)), missing: names(items.filter((i) => !i.done)) }));
  };
  const until = c.profile.legalStayUntil;
  const today = warsawToday();
  const left = until ? daysToFile(until, today) : null;
  return (
    <>
      <StatusLine
        word={done === 0 ? t("docsPending") : t("readyCount", { done, total: items.length })}
        tone={left !== null && left <= 14 ? "deadline" : "user"}
        sub={until ? (left! >= 0 ? t("fileByLeft", { date: shortDate(fileByDate(until)), n: left! }) : t("fileByPassedShort")) : t("noEndDate")}
        pct={(done / Math.max(1, items.length)) * 100}
        left={until ? t("startBy", { date: shortDate(startByDate(until)) }) : t("today")}
        right={until ? t("fileByShort", { date: shortDate(fileByDate(until)) }) : "—"}
      />
      {!until && <ButtonLink href="/app/residence/start" variant="secondary" icon="calendar">{t("addEndDate")}</ButtonLink>}
      <Button variant="secondary" icon="mila" className="rs-ask-list" onClick={askList}>{t("askList")}</Button>
      {GROUP_ORDER.map((g) => {
        const rows = items.filter((i) => i.group === g);
        if (g === "fees" && !rows.length) {
          return <Block key={g} title={t("fileEmployer")}><p className="rp-note">{tp("confirmFee")}</p></Block>;
        }
        if (!rows.length) return null;
        return (
          <Block key={g} title={g === "fees" && unquoted.length ? t("fileEmployer") : t(`group_${g}`)}
            aside={<span className="ui-meta ui-num">{rows.filter((r) => r.done).length}/{rows.length}</span>}>
            <ul className="rp-check">
              {rows.map((it) => <Row key={it.id} c={c} item={it} onOpen={() => setOpenId(it.id)} />)}
            </ul>
            {g === "fees" && unquoted.map(person => (
              <p className="rp-note" key={person.id}>{person.name || t("you")} · {tp("confirmFee")}</p>
            ))}
            {g === "fees" && !unquoted.length && <p className="rp-note">{t("feesNote")}</p>}
          </Block>
        );
      })}
      <CheckSheet item={open} title={openText?.title ?? ""} sub={openText?.sub ?? ""} vars={openText?.vars ?? {}} busy={busy}
        onClose={() => setOpenId(null)}
        onTick={(v) => { if (open) void act({ action: "tick", item: open.id, done: v }).then((ok) => ok && setOpenId(null)); }} />
      <p className="rp-note">{t("prepareNote")}</p>
      <div className="rs-actions">
        <ButtonLink href="/app/mos-sheet" variant="secondary" icon="prepare">{t("openFieldSheet")}</ButtonLink>
        <Button variant="primary" iconEnd="forward" disabled={busy} loading={busy} onClick={() => void act({ action: "stage", stage: "file" }).then((ok) => ok && router.push("/app/residence/file"))}>{t("readyToFile")}</Button>
      </div>
    </>
  );
}

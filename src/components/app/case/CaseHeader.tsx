"use client";
import { useState } from "react";
import Link from "next/link";
import { RESIDENCE_STAGES, type CaseSnapshot, type ResidenceStage } from "@/lib/case/types";
import { fileByDate, filingRecord } from "@/lib/residence/dates";
import { completedStages } from "@/lib/residence/path";
import { currentStage } from "@/lib/residence/stage";
import { Pill, Sheet, useToast } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { currentTag } from "@/lib/i18n/current";
import { factLabel, sourceLabel } from "../home/CaseStrip";

const filedLabel = (d: string) => new Intl.DateTimeFormat(currentTag(), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`)).replace("Sept", "Sep");

/** Compact: stage track, case number (tap to copy) and a row that opens every fact with its source. */
export function CaseHeader({ c }: { c: CaseSnapshot }) {
  const t = useT("case");
  const th = useT("home");
  const tr = useT("residence");
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  // Setup (the "start" stage) is done before the case page is reached, so the track shows the 7 stages after it.
  const PATH = RESIDENCE_STAGES.slice(1);
  const now = currentStage(c);
  const stage = now === "start" ? "prepare" : now;
  const at = PATH.indexOf(stage);
  const label = (s: ResidenceStage) => tr(`stage_${s}`);
  const next = PATH[at + 1];
  const facts = (["caseNumber", "office", "filedAt", "upoReceivedAt", "mosStatus", "inpolStatus"] as const).flatMap((k) => (c.facts[k] ? [[k, c.facts[k]!] as const] : []));
  const num = c.facts.caseNumber?.value;
  const copy = async (v: string) => {
    try { await navigator.clipboard.writeText(v); toast(t("caseNumberCopied"), { tone: "ok" }); } catch { toast(t("copyFailed"), { tone: "error" }); }
  };
  const complete = completedStages(c);
  const filed = filingRecord(c);
  const fileBy = c.profile.legalStayUntil;
  const dates = [
    fileBy && tr("fileByShort", { date: filedLabel(fileByDate(fileBy)) }),
    filed && t(filed.source.type === "email" ? "filedFromEmail" : "filed", { date: filedLabel(filed.day) }),
  ].filter(Boolean);
  return (
    <section className="cs-head ui-card" aria-label={t("caseSummary")}>
      <div className="cs-id">
        <div className="cs-id-top">
          <span className="cs-copy-label">{t("caseNumber")}</span>
          {facts.length > 0 && <button type="button" className="ui-btn ui-btn--sm" onClick={() => setOpen(true)}>{t("details")}<Icon name="forward" size={14} /></button>}
        </div>
        {num ? (
          <button type="button" className="cs-copy" onClick={() => void copy(num)} aria-label={t("copyNumber", { num })}>
            <span className="cs-num">{num}</span><Icon name="copy" size={16} />
          </button>
        ) : <span className="ui-meta">{t("noNumber")}</span>}
        {dates.length > 0 && <p className="cs-filed">{dates.join(" · ")}</p>}
      </div>
      <ol className="cs-stages" aria-label={t("caseStage")}>
        {PATH.map((s, i) => (
          <li key={s} className={i === at ? "is-now" : complete.has(s) ? "is-done" : undefined}
            aria-current={i === at ? "step" : undefined}>
            <span className="cs-stage-dot">{i !== at && complete.has(s) && <Icon name="check" size={11} />}</span>
            <span className="cs-stage-label">{label(s)}</span>
          </li>
        ))}
      </ol>
      <Link href={`/app/residence/${stage}`} className="cs-stage-caption">
        <b>{label(stage)}</b>
        <span>{next ? t("stepOfNext", { n: at + 1, total: PATH.length, next: label(next) }) : t("stepOf", { n: at + 1, total: PATH.length })}</span>
        <Icon name="forward" size={16} />
      </Link>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("caseDetails")}>
        <dl className="cs-facts">
          {facts.map(([k, f]) => (
            <div key={k} className="cs-fact">
              <dt>{factLabel(th, k)}</dt>
              <dd className={k === "caseNumber" ? "ui-num" : undefined}>{f.value}</dd>
              <Pill tone={f.confirmedByUser ? "ok" : "outline"}>{f.confirmedByUser ? t("confirmed", { source: sourceLabel(th, f.source.type) }) : sourceLabel(th, f.source.type)}</Pill>
            </div>
          ))}
        </dl>
        <p className="ui-meta">{t("factsNote")}</p>
      </Sheet>
    </section>
  );
}

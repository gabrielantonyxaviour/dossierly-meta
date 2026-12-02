"use client";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, InlineError, Row, Section, Sheet, useToast } from "@/components/ui";
import { Checkbox } from "@/components/ui/Checkbox";
import { resetActivePerson, setActivePerson } from "@/lib/client/person";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";
import { CHAT_KEY } from "../chat/useAgentChat";
import { useActivePerson } from "../people/usePeople";

/*
 * Delete one case and start again, without deleting the account. The deleted case is kept 30 days and listed here
 * with Restore and Erase now; after 30 days the server erases it. Deleting and erasing need a tick, like the account.
 */

type Archive = { id: string; personId: string; name: string | null; archivedAt: number; purgeAt: number };
type Pending = { kind: "delete" } | { kind: "restore"; a: Archive } | { kind: "erase"; a: Archive };

const send = async (url: string, method: "POST" | "DELETE", body?: unknown) => {
  const res = await fetch(url, {
    method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as { code?: string; next?: string; personId?: string };
  return { ok: res.ok, status: res.status, ...data };
};

export function CaseArchive({ name }: { name: string | null }) {
  const t = useT("settings");
  const tag = LOCALE_TAGS[useLocale()];
  const { toast } = useToast();
  const [archives, setArchives] = useState<Archive[] | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [keepUntil, setKeepUntil] = useState(0);
  const person = useActivePerson();
  const holder = person === "me";
  const day = (ms: number) => new Intl.DateTimeFormat(tag, { day: "numeric", month: "long" }).format(new Date(ms));

  const load = useCallback(() => fetch("/api/cases/archived", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: { archives: Archive[] }) => setArchives(j.archives))
    .catch(() => setArchives([])), []);
  useEffect(() => { void load(); }, [load]);

  const close = () => { if (busy) return; setPending(null); setAck(false); setErr(null); };
  const failed = (code?: string, status?: number) =>
    setErr(code === "payment_required" ? t("archiveNeedsHousehold") : code === "household_full" ? t("archiveHouseholdFull")
      : status === 429 ? t("archiveTooMany") : code === "case_changed" ? t("archiveChanged") : t("archiveFailed"));
  const forgetChat = () => { try { localStorage.removeItem(CHAT_KEY); } catch { /* storage blocked */ } };

  const run = async () => {
    if (!pending) return;
    setBusy(true); setErr(null);
    try {
      if (pending.kind === "delete") {
        const r = await send("/api/cases/archive", "POST", { personId: person });
        if (!r.ok) { failed(r.code, r.status); setBusy(false); return; }
        forgetChat();
        if (!holder) resetActivePerson();
        window.location.assign(r.next ?? "/app");
        return;
      }
      if (pending.kind === "restore") {
        const r = await send(`/api/cases/archived/${encodeURIComponent(pending.a.id)}/restore`, "POST");
        if (!r.ok) { failed(r.code, r.status); setBusy(false); return; }
        forgetChat();
        if (r.personId && r.personId !== "me") setActivePerson(r.personId); else resetActivePerson();
        window.location.assign("/app");
        return;
      }
      const r = await send(`/api/cases/archived/${encodeURIComponent(pending.a.id)}`, "DELETE");
      if (!r.ok) { failed(r.code, r.status); setBusy(false); return; }
      setBusy(false); close(); toast(t("archiveErased")); void load();
    } catch {
      setErr(t("archiveFailed")); setBusy(false);
    }
  };

  const who = name ?? t("archiveUnnamed");
  const title = !pending ? "" : pending.kind === "delete" ? (holder ? t("archiveDeleteYours") : t("archiveDeleteTheirs", { name: who }))
    : pending.kind === "restore" ? t("archiveRestoreTitle", { name: pending.a.name ?? t("archiveUnnamed") })
    : t("archiveEraseTitle", { name: pending.a.name ?? t("archiveUnnamed") });
  const needsAck = pending?.kind !== "restore";
  const confirm = pending?.kind === "delete" ? t("archiveDeleteConfirm") : pending?.kind === "erase" ? t("archiveEraseConfirm")
    : t("archiveRestoreConfirm");

  return (
    <Section title={t("archiveSection")}>
      <Card flush>
        <Row icon="refresh" title={holder ? t("archiveStartOver") : t("archiveDeleteRow", { name: who })}
          sub={t("archiveRowSub")} onClick={() => { setKeepUntil(Date.now() + 30 * 86_400_000); setPending({ kind: "delete" }); }} chevron />
        {(archives ?? []).map((a) => (
          <Row key={a.id} icon="clock" title={a.name ?? t("archiveUnnamed")}
            sub={t("archiveListSub", { deleted: day(a.archivedAt), erased: day(a.purgeAt) })}
            onClick={() => setPending({ kind: "restore", a })} chevron />
        ))}
      </Card>
      <Sheet open={pending !== null} onClose={close} title={title}
        footer={<>
          <Button onClick={close} disabled={busy}>{t("cancel")}</Button>
          <Button variant={pending?.kind === "restore" ? "primary" : "danger"} disabled={needsAck && !ack} loading={busy}
            onClick={() => void run()}>{confirm}</Button>
        </>}>
        <div className="st-delete">
          {pending?.kind === "delete" && <>
            <p className="ui-body">{holder ? t("archiveDeleteBodyYours") : t("archiveDeleteBodyTheirs", { name: who })}</p>
            <p className="ui-meta">{t("archiveKeep", { date: day(keepUntil) })}</p>
          </>}
          {pending?.kind === "restore" && <>
            <p className="ui-body">{t("archiveRestoreBody")}</p>
            {pending.a.personId === "me" && <p className="ui-meta">{t("archiveRestoreSwap")}</p>}
            <span><Button size="sm" variant="ghost" disabled={busy}
              onClick={() => { setErr(null); setPending({ kind: "erase", a: pending.a }); }}>{t("archiveEraseInstead")}</Button></span>
          </>}
          {pending?.kind === "erase" && <p className="ui-body">{t("archiveEraseBody")}</p>}
          {needsAck && <Checkbox checked={ack} onChange={setAck} disabled={busy}>
            {pending?.kind === "erase" ? t("deleteAck") : t("archiveAck")}</Checkbox>}
          {err && <InlineError message={err} />}
        </div>
      </Sheet>
    </Section>
  );
}

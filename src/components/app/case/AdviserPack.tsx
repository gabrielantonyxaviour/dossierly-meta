"use client";
import { useState } from "react";
import { Button, InlineError } from "@/components/ui";
import { CopyButton } from "@/components/CopyButton";
import { call, friendlyError } from "@/lib/client/api";
import { useT } from "@/lib/i18n/client";
import { Block } from "@/components/residence/parts";
import "@/components/residence/residence.css";
import "../residence/residence-app.css";

/*
 * Everything a tax adviser needs about this person's tax-office letters, as one plain text: each letter, how and
 * when it arrived, the deadline maths with the law quoted, what the office asked for and what is still open.
 * Dossierly does not advise; it hands a clean file to someone who can.
 */
export function AdviserPack({ documentId }: { documentId: string }) {
  const t = useT("case");
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    const params = new URLSearchParams({ documentId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    const r = await call<{ summary: string }>(`/api/letters/adviser-pack?${params}`);
    setBusy(false);
    if (r.ok) setSummary(r.data.summary);
    else setError(friendlyError(r));
  };
  const save = () => {
    if (!summary) return;
    const url = URL.createObjectURL(new Blob([summary], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "dossierly-tax-letters.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Block title={t("packTitle")}>
      {!summary && <p className="rp-note">{t("packIntro")}</p>}
      {error && <InlineError message={error} onRetry={() => void run()} />}
      {summary && (
        <div className="rs-draft">
          <div className="rs-draft-head"><b>{t("packReady")}</b><CopyButton text={summary} label={t("packCopy")} /></div>
          <p className="rs-draft-body">{summary}</p>
        </div>
      )}
      {summary
        ? <Button variant="secondary" icon="file" onClick={save}>{t("packSave")}</Button>
        : <Button variant="secondary" icon="file" loading={busy} onClick={() => void run()}>{t("packMake")}</Button>}
      {summary && <p className="rp-note">{t("packNote")}</p>}
    </Block>
  );
}

"use client";
import { useState } from "react";
import { Button, Card, InlineError, Row, Section, Sheet } from "@/components/ui";
import { Checkbox } from "@/components/ui/Checkbox";
import { useT } from "@/lib/i18n/client";
import { CHAT_KEY } from "../chat/useAgentChat";

/*
 * Permanent account deletion. Irreversible, so it sits last on the page, opens a sheet that says exactly what goes
 * and what stays, and needs an explicit tick before the red button works. The server does the erasure
 * (POST /api/account/delete) and clears the session cookie.
 */
export function DeleteAccount() {
  const t = useT("settings");
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const close = () => { if (busy) return; setOpen(false); setAck(false); setErr(null); };
  const remove = async () => {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/account/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { code?: string } | null;
        setErr(body?.code === "payment_pending" ? t("deletePending") : t("deleteFailed"));
        setBusy(false);
        return;
      }
      try { localStorage.removeItem(CHAT_KEY); localStorage.removeItem("dossierly:notices-read"); } catch { /* storage blocked */ }
      window.location.replace("/?account=deleted");
    } catch {
      setErr(t("deleteFailed"));
      setBusy(false);
    }
  };

  return (
    <Section title={t("deleteSection")}>
      <Card flush>
        <Row icon="alert" iconColor="var(--deadline)" title={t("deleteTitle")} sub={t("deleteSub")} onClick={() => setOpen(true)} chevron />
      </Card>
      <Sheet open={open} onClose={close} title={t("deleteSheetTitle")}
        footer={<><Button onClick={close} disabled={busy}>{t("cancel")}</Button><Button variant="danger" disabled={!ack} loading={busy} onClick={() => void remove()}>{t("deleteConfirm")}</Button></>}>
        <div className="st-delete">
          <p className="ui-body">{t("deleteBody")}</p>
          <p className="ui-meta">{t("deleteKeep")}</p>
          <Checkbox checked={ack} onChange={setAck} disabled={busy}>{t("deleteAck")}</Checkbox>
          {err && <InlineError message={err} />}
        </div>
      </Sheet>
    </Section>
  );
}

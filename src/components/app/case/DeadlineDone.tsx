"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { call, friendlyError } from "@/lib/client/api";
import { useT } from "@/lib/i18n/client";
import { useCaseData } from "../shell/case-data";
import { assist } from "../assistant/guide/assist";

/*
 * The person says they answered: the deadline closes, and the letter stage moves on. Reversible from the same
 * button, because a wrong tap must never hide a live deadline.
 */
export function DeadlineDone({ id, done }: { id: string; done: boolean }) {
  const t = useT("case");
  const { refresh } = useCaseData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flip = async () => {
    setBusy(true); setError(null);
    const r = await call(`/api/case/deadlines/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: done ? "open" : "done" }) });
    if (r.ok) await refresh();
    else setError(friendlyError(r));
    setBusy(false);
  };
  return (
    <>
      <Button variant={done ? "ghost" : "secondary"} icon={done ? "refresh" : "check"} loading={busy} onClick={() => void flip()} {...assist("deadline.mark_answered")}>
        {done ? t("reopenDeadline") : t("markAnswered")}
      </Button>
      {error && <span className="ui-meta" role="alert">{error}</span>}
    </>
  );
}

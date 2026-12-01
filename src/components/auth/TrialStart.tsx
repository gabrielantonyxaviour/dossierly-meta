"use client";
import Link from "next/link";
import { useState } from "react";
import { call, friendlyError } from "@/lib/client/api";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";

/** Starts the trial for the signed-in account, then offers the way into the app. */
export function TrialStart({ token }: { token: string }) {
  const t = useT("auth");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    const r = await call<{ endsAt: string }>("/api/trial/claim", { method: "POST", body: JSON.stringify({ token }) });
    setBusy(false);
    if (r.ok) { setEndsAt(r.data.endsAt); return; }
    const known: Record<string, string> = { trial_already: t("trialAlready"), trial_has_plan: t("trialHasPlan"), trial_expired: t("trialExpired"), trial_used_up: t("trialUsedUp"), trial_invalid: t("trialInvalid") };
    setError((r.code && known[r.code]) || friendlyError(r));
  };
  if (endsAt) {
    const when = new Date(endsAt).toLocaleString(LOCALE_TAGS[locale], { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    return (
      <div className="trial-actions" role="status">
        <p className="trial-on">{t("trialOn", { time: when })}</p>
        <Link className="btn btn-primary" href="/app">{t("trialOpen")}</Link>
      </div>
    );
  }
  return (
    <div className="trial-actions">
      <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy} onClick={() => void start()}>{busy ? t("trialWorking") : t("trialStart")}</button>
      {error && <p className="trial-error" role="alert">{error}</p>}
      {error && <Link className="btn btn-ghost" href="/app">{t("trialOpen")}</Link>}
    </div>
  );
}

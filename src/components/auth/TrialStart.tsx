"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { call, friendlyError } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";

/** Starts the trial for the signed-in account as soon as the page opens (no billing, no extra tap), then offers the app. */
export function TrialStart({ token }: { token: string }) {
  const t = useT("auth");
  const locale = useLocale();
  const [busy, setBusy] = useState(true);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [final, setFinal] = useState(false);
  const claim = async () => {
    const r = await call<{ endsAt: string }>("/api/trial/claim", { method: "POST", body: JSON.stringify({ token }) });
    setBusy(false);
    if (r.ok) { track("trial_started", { via: "link" }); setEndsAt(r.data.endsAt); return; }
    const known: Record<string, string> = { trial_already: t("trialAlready"), trial_has_plan: t("trialHasPlan"), trial_expired: t("trialExpired"), trial_used_up: t("trialUsedUp"), trial_invalid: t("trialInvalid") };
    setError((r.code && known[r.code]) || friendlyError(r));
    setFinal(!!(r.code && known[r.code]));
  };
  const start = async () => { setBusy(true); setError(null); await claim(); };
  useEffect(() => {
    const id = window.setTimeout(() => void claim(), 0);
    return () => window.clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
      {!final && <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy} onClick={() => void start()}>{busy ? t("trialWorking") : t("trialStart")}</button>}
      {error && <p className="trial-error" role="alert">{error}</p>}
      {error && <Link className={`btn ${final ? "btn-primary" : "btn-ghost"}`} href="/app">{t("trialOpen")}</Link>}
    </div>
  );
}

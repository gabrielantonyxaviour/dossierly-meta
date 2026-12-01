import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { TrialStart } from "@/components/auth/TrialStart";
import { checkTrialLink } from "@/lib/billing/trials";
import { getEnv } from "@/lib/server/env";
import { currentAccount } from "@/lib/server/account";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("auth");
  return { title: t("trialTitle"), robots: { index: false } };
}

/** A share link an admin made: 3 days of every feature, free. Signed out, it leads through sign-up and comes back here. */
export default async function TrialPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT("auth");
  const [check, account] = await Promise.all([checkTrialLink(getEnv(), token), currentAccount()]);
  const back = encodeURIComponent(`/trial/${token}`);
  return (
    <div className="auth">
      <div className="auth-card trial-card">
        <Link href="/" className="logo-link auth-brand" aria-label={t("homeAria")}><Logo size={24} /></Link>
        {check.ok ? (
          <>
            <h1 className="trial-title">{t("trialTitle")}</h1>
            <p className="trial-sub">{t("trialSub")}</p>
            {account ? <TrialStart token={token} /> : (
              <div className="trial-actions">
                <Link className="btn btn-primary" href={`/signup?next=${back}`}>{t("trialSignup")}</Link>
                <Link className="btn btn-ghost" href={`/signin?next=${back}`}>{t("trialSignin")}</Link>
              </div>
            )}
            <p className="tiny muted">{t("trialFine")}</p>
          </>
        ) : (
          <>
            <h1 className="trial-title">{t(check.code === "trial_expired" ? "trialExpired" : check.code === "trial_used_up" ? "trialUsedUp" : "trialInvalid")}</h1>
            <p className="trial-sub">{t("trialAsk")}</p>
            <div className="trial-actions"><Link className="btn btn-primary" href={account ? "/app" : "/"}>{t(account ? "trialOpen" : "trialHome")}</Link></div>
          </>
        )}
      </div>
    </div>
  );
}

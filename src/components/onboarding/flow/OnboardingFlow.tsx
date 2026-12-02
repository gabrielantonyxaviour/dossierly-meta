"use client";
import { SetupCopy, useSetupT } from "@/components/app/residence/start/SetupCopy";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { Profile } from "@/lib/case/types";
import type { OnboardingState } from "@/lib/server/onboarding";
import { failure, flowApi } from "@/lib/client/onboarding-flow";
import { MobileFlowHeader, MobilePage, ScreenTitle } from "@/components/ui";
import { LanguagePicker } from "@/components/LanguagePicker";
import { ONBOARDING_FLOW, SetupWizard, setupFlow, stepTitle } from "@/components/app/residence/start/SetupWizard";
import { wantsLetter } from "@/components/app/residence/start/YouExtra";
import { CaseFile } from "./CaseFile";
import { RestoreDeleted } from "./RestoreDeleted";
import "@/components/residence/residence.css";
import "@/components/app/residence/residence-app.css";
import { track } from "@/lib/client/analytics";

/**
 * Setup as a plain multi-step form (Gabriel, 18 Nov 2026: no voice here). Nine steps, one question group each;
 * every answer is saved to the server case and the step to the profile (and D1), so a refresh resumes on the same step. Mail, calendar,
 * forwarding and phone alerts are optional cards on the case home, not setup steps.
 */
type FormProps = { initial: OnboardingState; profile: Profile };

export function OnboardingFlow({ initial, profile: startingProfile }: FormProps) {
  const [profile, setProfile] = useState(startingProfile);
  return (
    <SetupCopy fullName={profile.fullName}>
      <OnboardingSteps initial={initial} profile={profile} setProfile={setProfile} />
    </SetupCopy>
  );
}

function OnboardingSteps({ initial, profile, setProfile }: FormProps & { setProfile: (p: Profile) => void }) {
  const t = useSetupT("residence");
  const router = useRouter();
  // The exact step lives in the profile; it counts only while D1 agrees (a restart sets D1 back to 1).
  const flow = setupFlow(ONBOARDING_FLOW, profile.permitType);
  const saved = profile.setupStep;
  const [at, setAt] = useState(() => {
    if (!saved || Math.min(6, saved) !== initial.step) return 0;
    return Math.max(0, flow.findIndex(s => ONBOARDING_FLOW.indexOf(s) >= saved - 1));
  });
  const [error, setError] = useState<string | null>(null);
  const id = flow[at]!;
  const [title, sub] = stepTitle(t, id, profile);

  const signIn = useCallback(() => router.push("/signin?next=%2Fonboarding"), [router]);

  const onStep = useCallback(async (i: number) => {
    const step = ONBOARDING_FLOW.indexOf(flow[i]!) + 1;
    const [r, p] = await Promise.all([flowApi.step(Math.min(6, step)), flowApi.profile({ setupStep: step })]);
    const bad = !r.ok ? r : !p.ok ? p : null;
    if (bad) { if (bad.status === 401) signIn(); else setError(failure(bad) ?? t("saveFailed")); return false; }
    if (p.ok) setProfile(p.data);
    return true;
  }, [flow, setProfile, signIn, t]);
  const saveProfile = useCallback(async (patch: Partial<Profile>) => {
    const r = await flowApi.profile(patch);
    if (!r.ok && r.status === 401) signIn();
    return r.ok ? r.data : null;
  }, [signIn]);
  const finish = async () => {
    const r = await flowApi.complete();
    if (!r.ok) { setError(failure(r) ?? t("saveFailed")); return; }
    track("case_created");
    router.push(wantsLetter(profile.situation === "letter") ? "/app/look" : "/app");
  };

  return (
    <main className="ob" data-screen={id}>
      <MobileFlowHeader title={t(`step_${id}`)} progress={{ at: at + 1, of: flow.length }} />
      <div className="ob-grid">
        <MobilePage actions="double" className="ob-talk">
          {at === 0 && <LanguagePicker compact className="ob-lang" />}
          {at === 0 && <RestoreDeleted />}
          <ScreenTitle title={title} sub={sub || undefined} />
          {error && <div className="ob-alert" role="alert"><p>{error}</p></div>}
          <SetupWizard flow={flow} profile={profile} setProfile={setProfile} start={at} onStep={onStep}
            saveProfile={saveProfile}
            onIndex={setAt} onFinish={finish} finishLabel={t("openCase")} fail={setError} />
        </MobilePage>
        <CaseFile profile={profile} step={ONBOARDING_FLOW.indexOf(id) + 1} />
      </div>
    </main>
  );
}

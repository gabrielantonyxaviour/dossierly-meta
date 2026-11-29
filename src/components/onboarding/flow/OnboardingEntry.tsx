"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorState } from "@/components/ui";
import { useActivePerson } from "@/components/app/people/usePeople";
import {
  getActivePerson, persistActivePerson, resetActivePerson, restoreActivePerson, setActivePerson,
} from "@/lib/client/person";
import { failure, flowApi } from "@/lib/client/onboarding-flow";
import { useT } from "@/lib/i18n/client";
import type { Profile } from "@/lib/case/types";
import type { OnboardingState } from "@/lib/server/onboarding";
import { OnboardingFlow } from "./OnboardingFlow";

/** The person selection lives in this tab. Resolve it before reading or restarting anyone's setup. */
export function OnboardingEntry({ again }: { again: boolean }) {
  const person = useActivePerson();
  return <SelectedSetup key={person} person={person} again={again} />;
}

function SelectedSetup({ person, again }: { person: string; again: boolean }) {
  const t = useT("onboarding");
  const router = useRouter();
  const [data, setData] = useState<{ initial: OnboardingState; profile: Profile } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    restoreActivePerson();
    const stopPersisting = persistActivePerson();
    let live = true;
    const current = () => live && getActivePerson() === person;
    async function load() {
      const r = await flowApi.state();
      if (!current()) return;
      if (!r.ok) {
        if (r.status === 401) router.replace("/signin?next=%2Fonboarding");
        else if (r.code === "not_your_person" && person !== "me") resetActivePerson();
        else setError(failure(r));
        return;
      }
      const { profile, onboarding } = r.data;
      const completed = onboarding.status === "completed";
      if (completed && profile.fullName && profile.permitType && !again) { router.replace("/app"); return; }
      if (again || completed) {
        const restart = await flowApi.restart();
        if (!current()) return;
        if (!restart.ok) { setError(failure(restart)); return; }
        if (again) window.history.replaceState(null, "", "/onboarding");
        setData({ initial: restart.data.onboarding, profile });
      } else {
        setData({ initial: onboarding, profile });
      }
    }
    if (current()) {
      // An explicit "me" selects the holder even for older sessions that last opened the shared sample.
      setActivePerson(person);
      void load();
    }
    return () => { live = false; stopPersisting(); };
  }, [again, attempt, person, router]);
  if (error) return <ErrorState message={error} onRetry={() => { setError(null); setAttempt(a => a + 1); }} />;
  return data ? <OnboardingFlow {...data} /> : <main className="ob" aria-busy="true">{t("fileBuilding")}</main>;
}

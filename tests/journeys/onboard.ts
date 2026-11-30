import { expect } from "vitest";
import { GET, POST } from "@/app/api/onboarding/route";
import { PATCH as profile } from "@/app/api/case/profile/route";
import { POST as residence } from "@/app/api/case/residence/route";
import { POST as createItem } from "@/app/api/case/[kind]/route";
import type { Profile } from "@/lib/case/types";
import type { Locale } from "@/lib/i18n/locales";
import type { OnboardingState } from "@/lib/server/onboarding";
import { json, type JourneySession } from "./session";
import { arjun, household, type Person } from "./people";

type State = { onboarding: OnboardingState; profile: Profile; email: string };

export async function onboard(
  s: JourneySession, p: Person, locale: Locale, show?: (state: State) => void,
) {
  const state = async () => json<State>(await GET(s.req("/api/onboarding")));
  const action = (body: unknown) => POST(s.req("/api/onboarding", "POST", body));
  const patch = async (body: Partial<Profile>) => {
    expect(await json(await profile(s.req("/api/case/profile", "PATCH", body)))).toMatchObject(body);
  };
  const initial = await state();
  show?.(initial);
  expect(initial).toMatchObject({ email: s.email, onboarding: { status: "new", step: 1 } });
  const progress = async (step: number) => {
    await patch({ setupStep: step });
    await json(await action({ action: "step", step: Math.min(6, step) }));
    const saved = await state();
    show?.(saved);
    expect(saved).toMatchObject({
      onboarding: { status: "in_progress", step: Math.min(6, step) }, profile: { setupStep: step },
    });
  };
  for (const [i, answer] of [
    { situation: p.situation }, { permitType: p.ground, organisation: p.organisation },
    { voivodeship: p.region, city: p.city }, { legalStayUntil: p.fileBy }, { employerPays: p.payer },
  ].entries()) {
    if (p.ground === "temporary_residence_business" && "employerPays" in answer) continue;
    await patch(answer);
    const skipPayer = p.ground === "temporary_residence_business" && "legalStayUntil" in answer;
    await progress(skipPayer ? 6 : i + 2);
  }
  const members = p === arjun ? household : [];
  await json(await residence(s.req("/api/case/residence", "POST", { action: "household", members })));
  await progress(7);
  await patch({ fullName: p.name, preferredLanguage: locale, country: "PL" });
  await progress(8);
  const summary = `Told Dossierly at setup: ${p.note}`;
  await json(await createItem(s.req("/api/case/events", "POST", { type: "note", summary }),
    { params: Promise.resolve({ kind: "events" }) }));
  await progress(9);
  const stage = p.situation === "letter" ? "waiting" : "prepare";
  await json(await residence(s.req("/api/case/residence", "POST", { action: "stage", stage })));
  await json(await action({ action: "complete" }));
  expect(await state()).toMatchObject({
    onboarding: { status: "completed" }, profile: { fullName: p.name, residenceStage: stage, preferredLanguage: locale },
  });
  const snapshot = await s.snapshot();
  expect(snapshot.events).toContainEqual(expect.objectContaining({ type: "note", summary }));
  return snapshot;
}

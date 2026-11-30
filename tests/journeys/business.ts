import { expect } from "vitest";
import { setupFlow, CASE_FLOW, ONBOARDING_FLOW } from "@/components/app/residence/start/SetupWizard";
import { stayProof } from "@/lib/residence/stay-proof";
import { buildQuery } from "@/lib/visit/query";
import { POST as commitInbox } from "@/app/api/onboarding/inbox/commit/route";
import { onboard } from "./onboard";
import { priya, ravi, type Person } from "./people";
import { assertPlan } from "./plans";
import { checkPlanScreen, showOnboarding } from "./screens";
import { json, type JourneySession } from "./session";
import { runStages } from "./stages";

export async function businessJourney(s: JourneySession, situation: "first" | "renew") {
  const first = situation === "first";
  const applicant: Person = {
    ...(first ? ravi : priya), situation, ground: "temporary_residence_business",
    name: first ? "Nadia Rahman" : "Amina Saleh", organisation: null,
    note: first ? "I run a translation business." : "I am continuing my bookkeeping business.",
    payer: "no", fees: [[340, 100]], total: 440,
  };
  for (const steps of [CASE_FLOW, ONBOARDING_FLOW]) {
    expect(setupFlow(steps, applicant.ground)).toEqual(steps.filter(step => step !== "employer"));
  }
  const snap = await onboard(s, applicant, "en", state => showOnboarding("en", state));
  expect(snap.profile.situation).toBe(situation);
  assertPlan(snap, { ...applicant, names: [applicant.name] });
  checkPlanScreen(snap.profile, applicant, "en");
  expect(buildQuery(snap, null, "fingerprints")).toContain("business activity (art. 142)");
  const source = {
    messageId: "businesscase", from: "office@example.test", subject: "Znak sprawy",
    receivedAt: "2026-11-29T10:00:00Z",
  };
  await json(await commitInbox(s.req("/api/onboarding/inbox/commit", "POST", {
    findings: [{
      kind: "fact", id: "f_number", key: "caseNumber", label: "Case number", value: "WSC.6151.7216.2026", source,
    }], summaries: [], addToCalendar: false,
  })));
  const committed = await s.snapshot();
  expect(committed.facts.caseNumber?.value).toBe("WSC.6151.7216.2026");
  expect(committed.profile.permitType).toBe(applicant.ground);
  await runStages(s);
  const saved = await s.snapshot();
  const formal = saved.deadlines.find(deadline => deadline.dueDate === "2026-12-10");
  expect(formal).toMatchObject({ engine: "kpa", status: "done" });
  expect(saved.documents.find(doc => doc.id === formal?.triggeredBy)).toMatchObject({ kind: "letter" });
  expect(stayProof(saved, saved.facts.filedAt!.value)?.lead).toContain("prowadzenia działalności gospodarczej");
}

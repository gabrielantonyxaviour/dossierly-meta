import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as billing } from "@/app/api/billing/status/route";
import { PATCH as patchProfile } from "@/app/api/case/profile/route";
import { POST as updateOnboarding } from "@/app/api/onboarding/route";
import type { Locale } from "@/lib/i18n/locales";
import { LOCALES } from "@/lib/i18n/locales";
import { MESSAGES } from "@/messages";
import { resolveRole } from "@/lib/model/roles";
import { checkStageKeys } from "../journeys/catalogue";
import { eraseJourney } from "../journeys/erase";
import { exerciseHousehold } from "../journeys/household";
import { onboard } from "../journeys/onboard";
import {
  arjun, household, karthik, kavya, nadia, oksana, olena, priya, ravi, vihaan, type Person,
} from "../journeys/people";
import { buyPass } from "../journeys/payment";
import { assertPlan } from "../journeys/plans";
import { checkPlanScreen, showOnboarding } from "../journeys/screens";
import { journeyEnvironment, json, startTime, type JourneySession } from "../journeys/session";
import { runStages } from "../journeys/stages";

vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));

// Exercise the real translator and fail if any screen relies on its missing-key fallback.
vi.mock("@/lib/i18n/translate", async (original) => {
  const real = await original<typeof import("@/lib/i18n/translate")>();
  const translator: typeof real.translator = (locale, ns) => {
    const translate = real.translator(locale, ns);
    return (key, vars) => {
      for (const lang of LOCALES) {
        const dict: Record<string, string> = MESSAGES[lang][ns] ?? {};
        if (!dict[key]?.trim()) throw new Error(`Missing ${lang}/${ns}.${key}`);
      }
      return translate(key, vars);
    };
  };
  return { ...real, translator };
});

let local: ReturnType<typeof journeyEnvironment>;
beforeEach(() => { local = journeyEnvironment(); });
afterEach(() => {
  try { local.assertOffline(); }
  finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

async function open(p: Person, locale: Locale = "en") {
  vi.setSystemTime(new Date(startTime));
  const email = p.name.toLowerCase().replaceAll(" ", ".") + "@example.test";
  const session = await local.signup(email, locale);
  await onboard(session, p, locale, (state) => showOnboarding(locale, state));
  // The wizard captures dependent age on a sponsor's roster. A standalone applicant currently needs a profile write.
  if (p === vihaan) await json(await patchProfile(session.req("/api/case/profile", "PATCH", { under16: true })));
  const snapshot = await session.snapshot();
  const names = [p.name, ...(p === arjun ? household.map(m => m.name) : [])];
  assertPlan(snapshot, { ...p, names });
  checkPlanScreen(snapshot.profile, p, locale);
  // A usable Meta key and a deployment misrouting a private vision request must still fail closed.
  expect(() => resolveRole("vision", { ...session.env, MODEL_VISION_USER_PROVIDER: "meta" }, "user"))
    .toThrow(expect.objectContaining({ code: "provider_blocked" }));
  checkStageKeys([snapshot]);
  return session;
}

async function finish(s: JourneySession, options?: Parameters<typeof runStages>[1]) {
  await runStages(s, options);
  const status = await json(await billing(s.req("/api/billing/status")));
  expect(status).toMatchObject({ lettersUsed: options?.extraLetters ? 3 : 2 });
  await eraseJourney(s);
}

describe("First work permit · Ravi Shankar Iyer", () => {
  it("takes the Kraków visa holder from email signup through card collection and erasure", async () => {
    await finish(await open(ravi));
  });
  it("keeps a first applicant in setup while required plan inputs are missing", async () => {
    const s = await local.signup("ravi.shankar.iyer@example.test");
    await json(await patchProfile(s.req("/api/case/profile", "PATCH", {
      fullName: ravi.name, permitType: ravi.ground, situation: "first", setupStep: 4,
    })));
    const res = await updateOnboarding(s.req("/api/onboarding", "POST", { action: "complete" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: expect.any(String), code: "incomplete_setup" });
    expect(await s.env.DB.prepare("SELECT completed_at FROM onboarding_progress WHERE account_id=?")
      .bind(s.userId).first()).toBeNull();
    await eraseJourney(s);
  });
});

describe("Work renewal · Priya Natarajan", () => {
  it("keeps the employer-paid Warszawa figures through renewal and erasure", async () => {
    await finish(await open(priya));
  });
});

describe("Family · Arjun, Kavya and Vihaan Mehta", () => {
  it("prices and exercises three distinct case files plus the paid holder’s roster", async () => {
    const sponsor = await open(arjun);
    await exerciseHousehold(sponsor);
    const spouse = await open(kavya);
    const child = await open(vihaan);
    expect(new Set([sponsor.userId, spouse.userId, child.userId]).size).toBe(3);
    for (const member of [sponsor, spouse, child]) {
      vi.setSystemTime(new Date(startTime));
      await finish(member);
    }
  });
});

describe("First student permit · Oksana Melnyk", () => {
  it("prices the study card and follows the Poznań case to erasure", async () => {
    await finish(await open(oksana));
  });
});

describe("EU Blue Card renewal · Karthik Subramanian", () => {
  it("retains the Gdańsk fee recipients and Blue Card documents", async () => {
    await finish(await open(karthik));
  });
});

describe("Already filed · Olena Kovalenko", () => {
  it("handles her joint PIT inquiry alongside paper, electronic and forwarded residence letters", async () => {
    const s = await open(olena);
    await buyPass(s, "one_case");
    await finish(s, { alreadyFiled: "2026-09-03", extraLetters: true });
  });
});

describe("Decisions · approved and refused", () => {
  it.each([false, true])("keeps legal dates, case stage and collection consistent (refused=%s)", async refused => {
    await finish(await open(refused ? priya : ravi), { refused });
  });
});

describe("Legacy business case saved as Other · Nadia Rahman", () => {
  it("retains the Other ground through the server flow without inferring work documents or fees", async () => {
    await finish(await open(nadia));
  });
});

describe("Interface languages · Ravi Shankar Iyer", () => {
  it.each(["hi", "uk", "ta"] as const)("resumes all nine setup screens in %s and preserves the case", async locale => {
    await finish(await open(ravi, locale));
  });
});

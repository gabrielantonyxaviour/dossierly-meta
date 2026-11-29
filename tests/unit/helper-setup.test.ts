import "./tax-test-guard";
import { createElement as h, Fragment } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StaticCaseData } from "@/components/app/shell/case-data";
import { ResidenceStageScreen } from "@/components/app/residence/StageScreen";
import { OnboardingFlow } from "@/components/onboarding/flow/OnboardingFlow";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { LOCALES } from "@/lib/i18n/locales";
import { I18nProvider } from "@/lib/i18n/client";
import { translator } from "@/lib/i18n/translate";

const { active } = vi.hoisted(() => ({ active: vi.fn(() => "me") }));
vi.mock("@/components/app/people/usePeople", async original => ({
  ...await original<typeof import("@/components/app/people/usePeople")>(), useActivePerson: active,
}));
vi.mock("next/navigation", async original => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));

const store = new CaseStore(memorySql());
const snapshot = store.snapshot();
const name = "Olena";
const profile = { ...snapshot.profile, fullName: "Olena Bondar" };
const escape = (s: string) => render(h(Fragment, null, s));

describe("residence setup for a helper", () => {
  it.each(LOCALES)("uses the selected person's first name in the in-app wizard in %s", locale => {
    active.mockReturnValue("p_olena");
    const c = { ...snapshot, profile };
    const html = render(h(I18nProvider, { locale, children:
      h(StaticCaseData, { snapshot: c, children: h(ResidenceStageScreen, { stage: "start" }) }),
    }));
    const t = translator(locale, "setup");
    for (const k of ["title_startOther", "sitTitleOther", "sitRenewOther", "stepperAriaOther"]) {
      expect(html).toContain(escape(t(k, { name })));
    }
  });

  it.each([
    [1, "sitFirstOther"], [2, "groundTitleOther"], [3, "regionTitleOther"], [4, "expirySubOther"],
    [5, "paysNoOther"], [6, "justMeOther"], [7, "fullNamePhOther"], [8, "letterToggleOther"], [9, "openCaseOther"],
  ] as const)("uses the helper voice in onboarding step %i and its case file", (step, key) => {
    active.mockReturnValue("p_olena");
    const initial = { status: "in_progress" as const, step: Math.min(6, step), revision: 1, completedAt: null };
    const html = render(h(OnboardingFlow, { profile: { ...profile, setupStep: step }, initial }));
    const t = translator("en", "setup");
    expect(html).toContain(escape(t(key, { name })));
    expect(html).toContain(escape(t("fileAriaOther", { name })));
    expect(html).not.toMatch(/\{(?:name|permit|office)\}/);
  });

  it("retains first-person choices for the account holder", () => {
    active.mockReturnValue("me");
    const c = { ...snapshot, profile };
    const html = render(h(StaticCaseData, { snapshot: c, children: h(ResidenceStageScreen, { stage: "start" }) }));
    expect(html).toContain("My first permit in Poland");
    expect(html).not.toContain("First permit in Poland for Olena");
  });
});

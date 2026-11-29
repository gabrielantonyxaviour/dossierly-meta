import { renderToStaticMarkup } from "react-dom/server";
import { expect } from "vitest";
import { OnboardingFlow } from "@/components/onboarding/flow/OnboardingFlow";
import { PlanSummary } from "@/components/app/residence/start/FamilyPlan";
import { ONBOARDING_FLOW } from "@/components/app/residence/start/SetupWizard";
import { I18nProvider } from "@/lib/i18n/client";
import { translator } from "@/lib/i18n/translate";
import type { Locale } from "@/lib/i18n/locales";
import type { Profile } from "@/lib/case/types";
import type { OnboardingState } from "@/lib/server/onboarding";
import type { Person } from "./people";
import { longDate, zl } from "@/components/app/residence/format";

export function showOnboarding(locale: Locale, state: { profile: Profile; onboarding: OnboardingState }) {
  const step = state.profile.setupStep ?? 1;
  const expected = ONBOARDING_FLOW[step - 1];
  const html = renderToStaticMarkup(
    <I18nProvider locale={locale}>
      <OnboardingFlow initial={state.onboarding} profile={state.profile} />
    </I18nProvider>,
  );
  expect(html).toContain(`data-screen="${expected}"`);
  const label = translator(locale, "residence")(`step_${expected}`);
  expect(html).toContain(renderToStaticMarkup(<>{label}</>));
}

export function checkPlanScreen(profile: Profile, p: Person, locale: Locale) {
  const plan = renderToStaticMarkup(<I18nProvider locale={locale}><PlanSummary profile={profile} /></I18nProvider>);
  if (p.fileBy && p.situation !== "letter") {
    const date = longDate(p.fileBy);
    expect(plan).toContain(renderToStaticMarkup(<>{translator(locale, "residence")("fileByTitle", { date })}</>));
  }
  expect(plan).toContain(p.name);
  if (p.total === null) {
    expect(plan).toContain(translator(locale, "prepare")("confirmFee"));
    expect(plan).not.toContain("0 zł");
  } else {
    expect(plan).toContain(translator(locale, "residence")("planFeesTotal", { total: zl(p.total), n: p.fees.length * 2 }));
  }
}

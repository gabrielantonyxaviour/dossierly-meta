import { renderToStaticMarkup as render } from "react-dom/server";
import { expect } from "vitest";
import { CaseHeader } from "@/components/app/case/CaseHeader";
import { AfterStage } from "@/components/app/residence/AfterStage";
import { DecisionStage } from "@/components/app/residence/DecisionStage";
import { shortDate } from "@/components/app/residence/format";
import { casePath } from "@/components/app/residence/path";
import { ResidenceHero } from "@/components/app/residence/ResidenceHome";
import { ResidenceStageScreen } from "@/components/app/residence/StageScreen";
import { WaitingStage } from "@/components/app/residence/WaitingStage";
import { StaticCaseData } from "@/components/app/shell/case-data";
import { nextStep } from "@/lib/case/next-step";
import type { CaseSnapshot, ResidenceStage } from "@/lib/case/types";
import { I18nProvider } from "@/lib/i18n/client";
import { isLocale } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/translate";
import { currentStage } from "@/lib/residence/stage";

const order = ["prepare", "file", "waiting", "letter", "visit", "decision", "after"];
const t = translator("en", "residence");

/** Render the actual fixed-data shell, including its two independently numbered stage indicators. */
export function checkStage(c: CaseSnapshot, expected: ResidenceStage) {
  expect(currentStage(c)).toBe(expected);
  const number = order.indexOf(expected) + 1;
  expect(number).toBeGreaterThan(0);
  const locale = isLocale(c.profile.preferredLanguage) ? c.profile.preferredLanguage : "en";
  const stageText = translator(locale, "residence");
  const heading = stageText("stageOf", { n: number, name: stageText(`stage_${expected}`) });
  const stage = render(<I18nProvider locale={locale}><StaticCaseData snapshot={c}>
    <ResidenceStageScreen stage={expected} />
  </StaticCaseData></I18nProvider>);
  expect(stage).toContain(render(<>{heading}</>));
  expect(render(<CaseHeader c={c} />)).toContain(`Step ${number} of 7`);
  const path = casePath(c, t);
  expect(path.map((p) => p.id)).toEqual(order);
  if ((expected === "file" || expected === "prepare") && c.profile.legalStayUntil) {
    const date = shortDate(c.profile.legalStayUntil);
    const hero = render(<ResidenceHero c={c} next={nextStep(c)} />);
    expect(hero).toContain(date);
    expect(path.find((p) => p.id === "file")?.date).toContain(date);
  }
  if (expected === "waiting") {
    expect(render(<WaitingStage c={c} />)).toContain("4 March 2027");
  }
}

export function checkRefusal(c: CaseSnapshot, appealDue: string) {
  const decision = render(<StaticCaseData snapshot={c}><DecisionStage c={c} /></StaticCaseData>);
  const home = render(<ResidenceHero c={c} next={nextStep(c)} />);
  for (const screen of [decision, home]) expect(screen).toContain(shortDate(appealDue));
}

export function checkAfterDuties(c: CaseSnapshot) {
  const html = render(<AfterStage c={c} />);
  const work = ["temporary_residence_work", "temporary_residence_blue_card"].includes(c.profile.permitType ?? "");
  expect(html).toContain(work ? "15 working days (art. 121)" : "15 working days (art. 113)");
  expect(html).toContain("If the address is on your card, exchange the card within 14 days");
  expect(html).toContain(shortDate("2028-11-28"));
  const hero = render(<ResidenceHero c={c} next={nextStep(c)} />);
  expect(hero).toContain(shortDate("2028-11-28"));
}

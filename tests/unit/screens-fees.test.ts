import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MosAttachments } from "@/components/app/mos/MosAttachments";
import { attachmentDetail } from "@/components/app/mos/resolve";
import { FileStage } from "@/components/app/residence/FileStage";
import { PrepareStage } from "@/components/app/residence/PrepareStage";
import { PlanSummary } from "@/components/app/residence/start/FamilyPlan";
import { GroundStep } from "@/components/app/residence/start/StartSteps";
import { StaticCaseData } from "@/components/app/shell/case-data";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { type Profile } from "@/lib/case/types";
import { LOCALES } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/translate";
import { MOS_ATTACHMENTS_STUDY } from "@/lib/legal/mos-form";

vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));

beforeEach(() => {
  vi.stubGlobal("fetch", () => { throw new Error("Network disabled in screen tests"); });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function snapshot(patch: Partial<Profile>) {
  const store = new CaseStore(memorySql());
  store.patchProfile({ fullName: "Vihaan Mehta", permitType: "temporary_residence_family", ...patch });
  return store.snapshot();
}

function prepare(c: ReturnType<typeof snapshot>) {
  return render(h(StaticCaseData, { snapshot: c, children: h(PrepareStage, { c }) }));
}

describe("residence permit and fee screens", () => {
  it("offers Other as a selectable ground and restores it when already saved", () => {
    const { profile } = snapshot({ permitType: "other" });
    const form = render(h(GroundStep, { profile, onNext: vi.fn(), busy: false }));
    const selected = form.match(/<button[^>]*aria-checked="true"[^>]*>.*?<\/button>/)?.[0];
    expect(selected).toContain("Other");
    expect(selected).not.toContain("Business");
    expect(form).toContain("Business");
  });

  it("shows a confirmation instruction on both screens when there is no fee quote", () => {
    const c = snapshot({ permitType: "other" });
    for (const html of [render(h(PlanSummary, { profile: c.profile })), prepare(c)]) {
      expect(html).toContain("The fee depends on your ground. Check it on the fee page of your office.");
      expect(html).not.toContain("0 zł");
      expect(html).not.toContain("0 separate transfers");
    }
  });

  it("preserves the name and role of each applicant when only a household member has a fee quote", () => {
    const c = snapshot({ permitType: "other", household: [{
      id: "kavya", name: "Kavya Mehta", relation: "spouse", birthYear: null, under16: false,
      permitType: "temporary_residence_family",
    }] });
    const html = render(h(PlanSummary, { profile: c.profile }));
    expect(html).toMatch(/Vihaan Mehta.*?The fee depends.*?Kavya Mehta.*?340 \+ 100 zł/);
    expect(html).not.toContain("Fees for everyone");
    expect(prepare(c)).toContain("Vihaan Mehta · The fee depends");
  });

  it.each([
    [{ under16: true }, 50],
    [{ birthYear: 2011 }, 50],
    [{ birthYear: 2010 }, 100],
    [{}, 100],
  ] as const)("uses the case holder's age %j in both fee screens", (age, card) => {
    const c = snapshot(age);
    const summary = render(h(PlanSummary, { profile: c.profile }));
    expect(summary).toContain(`340 + ${card} zł`);
    expect(summary).toContain(`${340 + card} zł`);
    expect(prepare(c)).toContain(`${card} zł residence card fee`);
  });

  it.each(["temporary_residence_study", "temporary_residence_work", "other", null] as const)(
    "scopes the university's electronic Annex 5 to study on File and MOS (%s)", permitType => {
      const c = snapshot({ permitType });
      const file = render(h(FileStage, { c }));
      const sheet = render(h(MosAttachments, { snap: c }));
      if (permitType === "temporary_residence_study") {
        expect(file).toContain("signs it electronically");
        expect(sheet).toContain("Annex 5");
      } else {
        expect(file).not.toContain("Annex 5");
        expect(sheet).not.toContain("Annex 5");
      }
    },
  );

  it.each(LOCALES)("keeps the authoritative destination for both transfer instructions in %s", locale => {
    const t = translator(locale, "mos");
    const details = MOS_ATTACHMENTS_STUDY.filter(a => a.kind === "payment").map(a => attachmentDetail(t, a));
    expect(details).toHaveLength(2);
    expect(details[0]).toContain("city office at the seat of the voivode");
    expect(details[1]).toContain("voivodeship office");
  });
});

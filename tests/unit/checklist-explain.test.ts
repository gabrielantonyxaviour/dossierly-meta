import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrepareStage } from "@/components/app/residence/PrepareStage";
import { StaticCaseData } from "@/components/app/shell/case-data";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import type { Profile } from "@/lib/case/types";
import { checklist } from "@/lib/residence/checklist";
import { BUSINESS_DOCUMENTS } from "@/lib/residence/business";
import { LOCALES } from "@/lib/i18n/locales";
import { messageFor } from "@/lib/i18n/translate";
import enExplain from "@/messages/en/explain.json";

/* Checklist items open an explanation sheet (no tick on tap); every item has its explanation in every language. */

vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));
beforeEach(() => {
  vi.stubGlobal("fetch", () => { throw new Error("Network disabled in screen tests"); });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function snapshot(patch: Partial<Profile>) {
  const store = new CaseStore(memorySql());
  store.patchProfile({ fullName: "Vihaan Mehta", permitType: "temporary_residence_work", ...patch });
  return store.snapshot();
}
const prepare = (c: ReturnType<typeof snapshot>) => render(h(StaticCaseData, { snapshot: c, children: h(PrepareStage, { c }) }));

describe("checklist explanations", () => {
  it("says 'Documents pending' with nothing ready, and the count once something is", () => {
    const none = prepare(snapshot({}));
    expect(none).toContain("Documents pending");
    const some = prepare(snapshot({ checklistDone: ["pesel"] }));
    expect(some).not.toContain("Documents pending");
    expect(some).toMatch(/1 of \d+ ready/);
  });

  it("renders rows as buttons that open the explanation, never as tick boxes, plus the ask button", () => {
    const html = prepare(snapshot({}));
    expect(html).not.toContain('role="checkbox"');
    expect(html).toContain("rs-check-open");
    expect(html).toContain("Open: Profil Zaufany login");
    expect(html).toContain("Ask Dossierly what to do first");
  });

  it("has what, why and how for every checklist key in every language, and 'without it' for the accounts", () => {
    const grounds: Profile["permitType"][] = ["temporary_residence_work", "temporary_residence_blue_card",
      "temporary_residence_business", "temporary_residence_study", "temporary_residence_family"];
    const keys = new Set<string>();
    for (const permitType of grounds) {
      const c = snapshot({ permitType, household: [{ id: "k1", name: "Aarav", relation: "child", birthYear: 2019, under16: true, permitType: "temporary_residence_family" }] });
      for (const item of checklist(c)) keys.add(item.key.replace(/For$/, ""));
    }
    for (const k of Object.keys(BUSINESS_DOCUMENTS)) keys.add(k);
    expect(keys.size).toBeGreaterThan(20);
    const missing: string[] = [];
    for (const loc of LOCALES) {
      for (const k of keys) {
        for (const part of ["what", "why", "how"]) if (!messageFor(loc, "explain", `${k}_${part}`)?.trim()) missing.push(`${loc}:${k}_${part}`);
      }
      for (const k of ["pesel", "trusted", "edelivery"]) if (!messageFor(loc, "explain", `${k}_none`)?.trim()) missing.push(`${loc}:${k}_none`);
    }
    expect(missing).toEqual([]);
  });

  it("keeps the same number of steps in every translation", () => {
    const off: string[] = [];
    for (const loc of LOCALES) {
      for (const [key, en] of Object.entries(enExplain as Record<string, string>)) {
        if (!key.endsWith("_how")) continue;
        const own = messageFor(loc, "explain", key) ?? "";
        if (own.split("\n").length !== en.split("\n").length) off.push(`${loc}:${key}`);
      }
    }
    expect(off).toEqual([]);
  });
});

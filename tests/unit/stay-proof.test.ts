import { describe, expect, it } from "vitest";
import { stayProof } from "@/lib/residence/stay-proof";
import type { CaseSnapshot } from "@/lib/case/types";

const snap = (over: Partial<CaseSnapshot["profile"]> = {}, facts: CaseSnapshot["facts"] = {}) =>
  ({ profile: { fullName: "Priya Natarajan", permitType: "temporary_residence_work", legalStayUntil: "2027-01-15", ...over }, facts }) as unknown as CaseSnapshot;

describe("show-this legal stay page", () => {
  it("shows nothing before a filing date exists", () => {
    expect(stayProof(snap(), null)).toBeNull();
  });
  it("states the filing date, the ground and art. 108 in Polish", () => {
    const src = { type: "user" as const, ref: null };
    const p = stayProof(snap({}, { caseNumber: { value: "WSC-II-S.6151.98765.2026", source: src, confirmedByUser: true } }), "2026-09-03")!;
    expect(p.lead).toContain("3 września 2026");
    expect(p.lead).toContain("pobyt czasowy i pracę");
    expect(p.rows.map((r) => r.value)).toContain("WSC-II-S.6151.98765.2026");
    expect(p.lawQuote).toContain("uważa się za legalny");
    expect(p.notOfficial).toMatch(/nie jest dokument urzędowy/);
  });
});

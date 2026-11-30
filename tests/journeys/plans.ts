import { expect } from "vitest";
import { casePath } from "@/components/app/residence/path";
import { shortDate } from "@/components/app/residence/format";
import type { CaseSnapshot, PermitType, Profile, Voivodeship } from "@/lib/case/types";
import { MOS_FEES } from "@/lib/legal/mos-form";
import { checklist } from "@/lib/residence/checklist";
import { fileByDate, startByDate } from "@/lib/residence/dates";
import { feeLines, feeTotal, FEE_ACCOUNTS, stampDuty, VOIVODESHIP_INFO } from "@/lib/residence/model";

export interface ExpectedPlan {
  ground: PermitType;
  fileBy: string | null;
  startBy: string | null;
  city: string;
  region: Voivodeship;
  payer: Profile["employerPays"];
  names: readonly string[];
  fees: ReadonlyArray<readonly [number, number]>;
  total: number | null;
}

const documents: Record<PermitType, string[]> = {
  temporary_residence_work: ["insurance", "housing", "contract", "annex"],
  temporary_residence_blue_card: ["insurance", "housing", "contract", "qualifications", "annex"],
  temporary_residence_study: ["insurance", "housing", "university", "means"],
  temporary_residence_family: ["insurance", "housing", "sponsor_card", "income", "civil", "translations"],
  temporary_residence_business: [
    "housing", "business_insurance", "business_registration", "business_income", "business_evidence", "business_annex",
  ],
  other: [],
};

/** Read the same snapshot through the setup plan, Prepare checklist and Home's seven-stage path. */
export function assertPlan(snap: CaseSnapshot, e: ExpectedPlan) {
  const p = snap.profile;
  const family = p.household ?? [];
  expect(p).toMatchObject({ permitType: e.ground, city: e.city, voivodeship: e.region, employerPays: e.payer });
  expect([p.fullName, ...family.map((m) => m.name)]).toEqual(e.names);
  expect(VOIVODESHIP_INFO[e.region].seat).toBe(e.city);
  expect(p.legalStayUntil ?? null).toBe(e.fileBy);
  const path = casePath(snap, (key, vars) => key === "byDate" ? String(vars?.date) : key);
  expect(path.map((step) => step.id)).toEqual(["prepare", "file", "waiting", "letter", "visit", "decision", "after"]);
  if (p.legalStayUntil && e.fileBy) {
    expect(fileByDate(p.legalStayUntil)).toBe(e.fileBy);
    expect(startByDate(p.legalStayUntil)).toBe(e.startBy);
    if (!snap.facts.filedAt && !snap.facts.upoReceivedAt) {
      expect(path.slice(0, 2).map((step) => step.date)).toEqual([shortDate(e.fileBy), shortDate(e.fileBy)]);
    }
  }
  const items = checklist(snap);
  const nonFees = items.filter((item) => item.group !== "fees");
  const familyIds = family.length ? ["fam_civil", "fam_translate", "fam_income"] : [];
  expect(nonFees.map((item) => item.id)).toEqual([
    "pesel", "trusted", "edelivery", "photo", "passport", ...documents[e.ground], ...familyIds,
  ]);
  const lines = feeLines({ name: p.fullName!, permitType: p.permitType, under16: p.under16 }, family);
  expect(lines.map((l) => [l.stamp, l.card])).toEqual(e.fees);
  const transfers = items.filter((item) => item.group === "fees");
  expect(transfers.map((row) => row.vars?.amount)).toEqual(e.fees.flat());
  expect(transfers.map((row) => row.id)).toEqual(lines.flatMap((l) => [
    `fee_stamp_${l.memberId}`, `fee_card_${l.memberId}`,
  ]));
  if (e.total === null) {
    expect(stampDuty(p.permitType)).toBeNull();
    expect(lines).toEqual([]);
    return;
  }
  expect(lines.map((l) => l.who)).toEqual(e.names);
  expect(feeTotal(lines)).toBe(e.total);
  const accounts = FEE_ACCOUNTS[e.region];
  // The official fee tables archived with the project's 2026 research list distinct transfer destinations.
  if (e.region === "mazowieckie") {
    expect(accounts?.stamp.account).toBe("21 1030 1508 0000 0005 5000 0070");
    expect(accounts?.card.account).toBe("83 1010 1010 0137 1022 3100 0000");
  } else if (e.region === "pomorskie") {
    expect(accounts?.stamp.account).toBe("31 1240 1268 1111 0010 3877 3935");
    expect(accounts?.card.account).toBe("07 1010 1140 0169 1322 3100 0000");
  } else {
    expect(accounts).toBeUndefined();
  }
  if (e.ground === "temporary_residence_study") {
    const mos = MOS_FEES.filter((f) => ["stamp_duty_study", "residence_card"].includes(f.id));
    expect(mos.map((f) => f.amountPln)).toEqual(e.fees[0]);
  }
}

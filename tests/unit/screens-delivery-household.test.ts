import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AfterStage } from "@/components/app/residence/AfterStage";
import { shortDate } from "@/components/app/residence/format";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { residenceDelivery } from "@/lib/look/residence-delivery";
import { commitRequestSchema } from "@/lib/look/types";
import { planResidenceAction } from "@/lib/residence/actions";

describe("residence delivery confirmation", () => {
  const date = "2026-12-08";
  it("requires an opened or unopened answer for e-Doręczenia", () => {
    expect(residenceDelivery("electronic", null, date)).toBeNull();
  });

  it.each([
    ["opened", { kind: "electronic", date }],
    ["unopened", { kind: "electronic_unopened", arrivalDate: date, channel: "e_doreczenia" }],
  ] as const)("submits the %s date in the field the commit route counts", (status, expected) => {
    const delivery = residenceDelivery("electronic", status, date);
    expect(commitRequestSchema.parse({ lookId: "lk_12345678", delivery }).delivery).toEqual(expected);
  });

  it("keeps paper delivery and first-notice dates independent of the electronic choice", () => {
    expect(residenceDelivery("notice", "opened", date)).toEqual({ kind: "notice", firstNoticeDate: date });
    expect(residenceDelivery("delivered", "unopened", date)).toEqual({ kind: "delivered", date });
  });
});

describe("household expiry dates", () => {
  it("uses the decision for each identified person, including after the roster is reordered", () => {
    const store = new CaseStore(memorySql());
    const family = "temporary_residence_family" as const;
    const holder = { outcome: "approved" as const, deliveredOn: "2026-12-03", cardCollectedOn: "2026-12-10" };
    const spouse = {
      id: "mkavya", name: "Kavya Mehta", relation: "spouse" as const, birthYear: null,
      under16: false, permitType: family,
    };
    const child = { ...spouse, id: "mvihaan", name: "Vihaan Mehta", relation: "child" as const, under16: true };
    store.patchProfile({
      fullName: "Arjun Mehta", permitType: family, decision: { ...holder, validUntil: "2029-07-14" },
      household: [{ ...spouse, decision: { ...holder, validUntil: "2028-11-12" } }, child],
    });
    const edit = planResidenceAction(store.snapshot(), { action: "household", members: [child, spouse] }, "2027-01-06");
    store.patchProfile(edit.profile!);
    const html = renderToStaticMarkup(createElement(AfterStage, { c: store.snapshot() }));
    const rows = html.slice(html.indexOf("Your household")).split(/Arjun Mehta|Vihaan Mehta|Kavya Mehta/);
    expect(rows[1]).toContain(`Card ends ${shortDate("2029-07-14")}`);
    expect(rows[2]).toContain("Date unknown");
    expect(rows[2]).not.toContain("Card ends");
    expect(rows[3]).toContain(`Card ends ${shortDate("2028-11-12")}`);
  });

  it("shows an unknown date for a holder with no recorded expiry", () => {
    const store = new CaseStore(memorySql());
    const html = renderToStaticMarkup(createElement(AfterStage, { c: store.snapshot() }));
    expect(html.slice(html.indexOf("Your household"))).toContain("Date unknown");
  });
});

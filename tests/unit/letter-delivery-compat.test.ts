import "./tax-test-guard";
import { expect, it } from "vitest";
import { memorySql } from "@/lib/case/memory-sql";
import { CASE_QUERIES, CaseStore } from "@/lib/case/store";
import { computeAuthorityDeadline } from "@/lib/legal/letter-deadline";
import { caseAdviserPack } from "@/lib/legal/tax/case-pack";
import { commitRequestSchema } from "@/lib/look/types";

const arrivalDate = "2026-11-02";
const lookId = "lk_compat123";
const kind = "electronic_unopened";
const period = { amount: 14, unit: "days" } as const;

it("accepts a single unopened request and applies each authority's default or explicit channel", () => {
  for (const [family, channel, startDate] of [
    ["residence", undefined, "2026-11-17"], ["residence", "e_doreczenia", "2026-11-17"],
    ["residence", "e_urzad_skarbowy", null], ["tax", undefined, "2026-11-16"],
    ["tax", "e_urzad_skarbowy", "2026-11-16"], ["tax", "e_doreczenia", "2026-11-17"],
  ] as const) {
    const request = { lookId, delivery: { kind, arrivalDate, channel } };
    const { delivery } = commitRequestSchema.parse(request);
    if (delivery?.kind !== kind) throw new Error("Unopened delivery did not round trip");
    expect(computeAuthorityDeadline(family, { start: delivery, period })?.startDate ?? null).toBe(startDate);
  }
  for (const delivery of [{ kind, sentDate: arrivalDate }, { kind, arrivalDate: "2026-02-30" }]) {
    expect(commitRequestSchema.safeParse({ lookId, delivery }).success).toBe(false);
  }
});

it("reads old stored tax delivery through item, snapshot, adviser pack and patch", async () => {
  const sql = memorySql();
  const store = new CaseStore(sql);
  const doc = store.create("documents", { id: "doc_old", kind: "letter", title: "Wezwanie",
    extractedFields: { authorityFamily: "tax" } });
  const legacyRow = { ...doc, taxEvidence: { asks: [], requestedDocumentIds: [], deadline: {
    period, from: "delivery", quote: "14 dni", fixedDate: null,
    delivery: { kind, sentDate: arrivalDate, channel: "e_urzad_skarbowy" },
  } } };
  sql.exec(CASE_QUERIES.putItem, "documents", doc.id, JSON.stringify(legacyRow));
  const canonical = { kind, arrivalDate, channel: "e_urzad_skarbowy" };
  const snap = store.snapshot();
  expect(store.get("documents", doc.id)?.taxEvidence?.deadline.delivery).toEqual(canonical);
  expect(snap.documents[0].taxEvidence?.deadline.delivery).toEqual(canonical);
  const pack = await caseAdviserPack(snap, snap.documents[0], "fixture");
  expect(pack.data.letters[0].calculation).toMatchObject({ deliveryDate: "2026-11-16", dueDate: "2026-11-30" });
  expect(store.patch("documents", doc.id, { title: "Tax inquiry" }).taxEvidence?.deadline.delivery).toEqual(canonical);
});

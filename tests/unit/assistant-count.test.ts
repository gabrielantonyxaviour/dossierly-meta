import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { caseClient } from "@/lib/case/client";
import { residenceDeliveryRequest, taxDeliveryRequest } from "@/lib/legal/delivery-request";
import { guideWorld } from "./assistant-guide-helpers";
import { countHand, countAnswers, countRefusals, deliveries, letterPage, printedDate } from "./assistant-guide-shapes";

import { NOW } from "./assistant-fixtures";

afterEach(() => vi.useRealTimers());

for (const tax of [false, true]) {
  const routes = tax ? [...deliveries, { ...deliveries[2]!, inbox: "e_urzad_skarbowy" as const }] : deliveries;
  it.each(routes)(`matches the saved ${tax ? "tax" : "residence"} deadline for %j`, async answers => {
    const { ask, account, env } = await guideWorld();
    const cases = caseClient(account, env);
    const before = await cases.snapshot();
    const document_id = tax ? "doc_tax" : "doc_new";
    const { final, trace } = await ask({ text: "It reached me on 2026-11-16.", origin: "page",
      route_choice: { walkthrough: "count_deadline", route: "tell" } }, [
      ["navigate", letterPage(document_id)], ["count_deadline", countAnswers(document_id, answers)],
    ], "I saved it.");
    expect(trace).toContain("chat_task_only:");
    expect(final.ui_actions ?? []).toEqual([]);
    expect(final.text).not.toContain("I saved it");
    expect(final.text).toContain("Nothing is saved");
    expect(await cases.snapshot()).toEqual(before);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const { deadline } = await cases.recordLetterDelivery({ documentId: document_id,
      delivery: tax ? taxDeliveryRequest(answers) : residenceDeliveryRequest(answers) });
    expect(final.blocks).toContainEqual(expect.objectContaining({
      type: "deadline_preview", saved: false, documentId: document_id, dueDate: deadline.dueDate,
      startDate: deadline.startDate, steps: deadline.steps.slice(0, 8), rule: deadline.rule,
    }));
    expect(final.suggestions?.[0]?.action).toEqual({ type: "walkthrough", id: "count_deadline", document_id });
  });
}

it.each(countRefusals)("refuses %s %j (%s) without a preview", async (text, args, reason) => {
  const { ask } = await guideWorld();
  const { final, trace } = await ask({ text }, [["count_deadline", args]], "Which calendar date was it?");
  expect(trace).toContain(reason + ":");
  expect(final.blocks?.some(b => b.type === "deadline_preview")).toBeFalsy();
});

it("uses a typed date two turns earlier or a printed date on that particular letter", async () => {
  const { ask } = await guideWorld();
  const first = await ask({ text: "The date was 2026-11-16." }, [], "Which letter was it?");
  const thread_id = first.final.thread_id;
  await ask({ thread_id, text: "The request for a photograph." }, [], "How did it arrive?");
  const { final } = await ask({ thread_id, text: "By hand." }, [["count_deadline", countHand]]);
  expect(final.blocks?.find(b => b.type === "deadline_preview")?.startDate).toBe(countHand.date);
  const printed = await ask({ text: "The printed date is also when I received it." },
    [["count_deadline", printedDate]]);
  expect(printed.final.blocks?.find(b => b.type === "deadline_preview")?.startDate).toBe("2026-11-09");
});

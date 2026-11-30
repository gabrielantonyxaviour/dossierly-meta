import "./assistant-nolive";
import { expect, it } from "vitest";
import { fixedLine } from "@/lib/assistant/fixed-lines";
import { TARGETS } from "@/lib/assistant/registry/targets";
import { WALKTHROUGHS } from "@/lib/assistant/registry/walkthroughs";
import type { PageContext } from "@/lib/assistant/schema";
import { TOOL_DEFS } from "@/lib/assistant/tools";
import { run } from "./assistant-guard-fixtures";
import { guideWorld } from "./assistant-guide-helpers";

const date = "letter.delivery.date";
const count = "letter.delivery.count";
const page: PageContext = { page: "letter", entity: { kind: "document", id: "doc_new" }, targets: [date, count] };
const repeated = "Where do I put the date the letter reached me?";

it("points again in the same chat even when the scripted provider would only reply with text", async () => {
  const { ask } = await guideWorld();
  const first = await ask({ page_context: page, text: repeated });
  const again = await ask({ page_context: page, text: repeated, thread_id: first.final.thread_id });
  for (const { provider, final } of [first, again]) {
    expect(final.ui_actions).toEqual([{ type: "point", target: date }]);
    expect(final.text).toBe(fixedLine("target." + date, "en"));
    expect(provider.calls).toHaveLength(0);
    expect(final.left_today).toBe(60);
  }
  expect(again.final.message_ids[1]).not.toBe(first.final.message_ids[1]);
});

it.each([
  ["en", "Where is the Documents tab?"],
  ["hi", fixedLine("target.case.tab.documents", "hi") + " कहाँ है?"],
  ["uk", "Де " + fixedLine("target.case.tab.documents", "uk") + "?"],
  ["ta", fixedLine("target.case.tab.documents", "ta") + " எங்கே?"],
] as const)("resolves the Documents caption from Home in %s", async (locale, text) => {
  const { ask } = await guideWorld();
  const { provider, final } = await ask({ text, locale, page_context: { page: "home" } });
  expect(provider.calls).toHaveLength(0);
  expect(final.ui_actions).toEqual([{ type: "navigate", page: "case", route: "/app/case" },
    { type: "point", target: "case.tab.documents" }]);
  expect(final.text).toBe(fixedLine("target.case.tab.documents", locale));
});

it("points to Count on a where-to-count ask and checks availability on every turn", async () => {
  const { ask } = await guideWorld();
  const text = "Show me where to count my deadline";
  const { final } = await ask({ text, page_context: page });
  expect(final.ui_actions).toEqual([{ type: "point", target: count }]);
  expect(final.text).toBe(fixedLine("target." + count, "en"));
  const hidden = await ask({ text, page_context: { ...page, targets: [date] }, thread_id: final.thread_id });
  expect(hidden.final.text).toBe(fixedLine("line.cant_show", "en"));
  expect(hidden.final.ui_actions ?? []).toEqual([]);
});

it("returns just the fixed line when a where turn ends with prose or navigation alone", async () => {
  const { ask } = await guideWorld();
  const text = "Where is the control for that letter?";
  for (const calls of [[], [["navigate", { page: "case", tab: "documents" }]]] as [string, unknown][][]) {
    const { final } = await ask({ text }, calls, "Open the invented tab.");
    expect(final.text).toBe(fixedLine("line.cant_show", "en"));
    expect(final.ui_actions ?? []).toEqual([]);
    expect(final.suggestions ?? []).toEqual([]);
  }
});

it.each(["en", "hi", "uk", "ta"] as const)("keeps the captions and strips model annotations in %s", async locale => {
  const { ask } = await guideWorld();
  const routeLabel = fixedLine("target.letter.delivery.route", locale);
  const dateLabel = fixedLine("target." + date, locale);
  const reply = `${routeLabel} (letter.delivery.route). ${dateLabel} letter.delivery.date.`;
  const { final, provider } = await ask({ text: "Where do I enter that?", locale, page_context: page },
    [["point_at", { target: date }]], reply);
  expect(final.ui_actions).toEqual([{ type: "point", target: date }]);
  expect(final.text).toBe(`${routeLabel}. ${dateLabel}.`);
  expect(provider.calls[0]?.system).toContain("visible caption only");
});

it.each(["en", "hi", "uk", "ta"] as const)("covers every registered identifier in G5 in %s", locale => {
  const label = fixedLine("target.letter.delivery.route", locale);
  const ids = [...TARGETS.map(t => t.id), ...TOOL_DEFS.map(t => t.function.name),
    ...WALKTHROUGHS.flatMap(w => [w.id, ...w.steps.flatMap(s => [s.id, s.sayKey, `${w.id}.${s.id}`])])];
  for (const id of new Set(ids)) {
    expect(run(`${label} (${id}).`, locale).text).toBe(label + ".");
    expect(run(`${label} ${id}.`, locale).text).toBe(label + ".");
    expect(run(id, locale).text).not.toBe(id);
  }
  expect(run(`${label} step_id: date.`, locale).text).toBe(label + ".");
});

it("keeps ordinary English words shared by a step id and a caption", () => {
  const line = "Open the letter and choose the date it reached you.";
  expect(run(line).text).toBe(line);
});

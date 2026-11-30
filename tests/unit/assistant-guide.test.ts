import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { Ledger } from "@/lib/assistant/ledger";
import { makeMasker } from "@/lib/assistant/masking";
import { startWalkthrough } from "@/lib/assistant/tools/guide";
import type { ToolCtx } from "@/lib/assistant/tools/types";
import { fixedLine } from "@/lib/assistant/fixed-lines";
import { walkthroughByName } from "@/lib/assistant/guide/names";
import type { PageContext } from "@/lib/assistant/schema";
import { caseClient } from "@/lib/case/client";
import { guideWorld } from "./assistant-guide-helpers";
import { countedWalk, deadlineHint, letterHints, pointDate,
  refusedShapes, tabHint, walkNames, malformedTopic, privateHint, pointCard, unknownTarget,
  startNamed } from "./assistant-guide-shapes";
import { NAME, NOW, PESEL } from "./assistant-fixtures";

afterEach(() => vi.restoreAllMocks());
const page: PageContext = { page: "letter", entity: { kind: "document", id: "doc_new" },
  targets: ["letter.delivery.date", "letter.delivery.route"] };
const point = { type: "point", target: "letter.delivery.date" };
const nav = { type: "navigate", page: "letter", route: "/app/case/documents/doc_new" };
const show = { walkthrough: "count_deadline", route: "show" } as const;

it.each(letterHints)("accepts a natural letter hint %j and points on the destination", async hint => {
  const { ask } = await guideWorld();
  const { final, stages } = await ask({}, [["navigate", hint], ["point_at", pointDate]]);
  expect(final.ui_actions).toEqual([nav, point]);
  expect(stages.map(s => s.key)).toContain("stage.finding_place");
});

it("lists registered labels, reachable controls and live jobs without forwarding client text", async () => {
  const { ask } = await guideWorld();
  const targets = [...page.targets!, "forged_target_text"];
  const { provider, trace } = await ask({ page_context: { ...page, targets } },
    [["app_guide", malformedTopic]]);
  expect(JSON.stringify(provider.calls[0]?.messages))
    .toContain("ON SCREEN: letter.delivery.date: The date it reached you");
  expect(trace).not.toContain("forged_target_text");
  expect(trace).toContain("on_page");
  expect(trace).toContain("reachable");
  expect(trace).toContain("Count your deadline");
});

it("resolves deadline aliases, upper-case tabs and related detail entities", async () => {
  const { ask } = await guideWorld();
  const result = await ask({}, [["navigate", deadlineHint], ["point_at", pointCard]]);
  expect(result.final.ui_actions).toEqual([{ ...nav, route: "/app/case/documents/doc_sum" },
    { type: "point", target: "letter.deadline_card" }]);
  expect((await ask({ text: "Open Documents." }, [["navigate", tabHint]])).final.ui_actions)
    .toEqual([{ type: "navigate", page: "case", route: "/app/case?tab=documents" }]);
});

it.each(refusedShapes)("explains a refused %s %j with %s", async (tool, args, reason) => {
  const { ask } = await guideWorld();
  const { final, trace } = await ask({}, [[tool, args]]);
  expect(trace).toContain(reason + ":");
  expect(final.ui_actions ?? []).toEqual([]);
  if (reason === "entity_unresolved") {
    expect(trace).toContain("#doc_tax");
    expect(trace).toContain("#doc_new");
  }
});

it("keeps the first refused entity from being silently replaced", async () => {
  const { ask } = await guideWorld();
  const logger = vi.spyOn(console, "info").mockImplementation(() => {});
  const { trace, final } = await ask({ page_context: page }, [
    ["navigate", privateHint], ["point_at", pointDate],
  ]);
  expect(trace).toContain("entity_refused_earlier:");
  expect(final.text).toBe(fixedLine("line.not_in_case", "en"));
  expect(final.ui_actions ?? []).toEqual([]);
  expect(logger.mock.calls).toHaveLength(2);
  const log = JSON.stringify(logger.mock.calls);
  expect(log).toContain("not_in_case");
  expect(log).toContain("entity_refused_earlier");
  for (const value of [PESEL, NAME, "2026-11-20"]) expect(log).not.toContain(value);
});

it.each(walkNames)("resolves %s and swaps any tentative moves for route chips", async name => {
  expect(walkthroughByName(name)?.id).toBe("count_deadline");
  const { ask } = await guideWorld();
  const { final, trace } = await ask({ text: "Help with this job" }, [
    ["navigate", letterHints[0]], ["start_walkthrough", startNamed(name)], ["point_at", pointDate],
  ]);
  expect(trace).toContain("route_choice_required:");
  expect(final.ui_actions ?? []).toEqual([]);
  expect(final.suggestions?.map(s => s.action)).toEqual(["tell", "show"].map(route =>
    ({ type: "route", walkthrough: "count_deadline", route })));
});

it("returns the live ids on an unknown walkthrough", async () => {
  const { ask } = await guideWorld();
  const { trace } = await ask({ text: "Help me" }, [["start_walkthrough", startNamed("pay_fee")]]);
  expect(trace).toContain("walkthrough_unknown: Choose a live walkthrough: count_deadline");
});

it.each([
  ["en", "Right here.", "Open the imaginary Documents menu."],
  ["hi", "यहीं।", "दस्तावेज़ वाला टैब खोलें।"],
  ["uk", "Ось тут.", "Відкрийте вкладку документів."],
  ["ta", "இங்கே.", "ஆவணங்கள் தாவலைத் திறக்கவும்."],
] as const)("keeps the step and replaces invented directions in %s", async (locale, pointerOnly, invented) => {
  const { ask } = await guideWorld();
  const step = await ask({ locale, page_context: page, walkthrough: { id: "count_deadline", step: "date" } },
    [["point_at", pointDate]], pointerOnly);
  expect(step.trace).toContain("walkthrough_active:");
  expect(step.final.text).toBe(fixedLine("wt.cd.date", locale));
  expect(step.final.suggestions ?? []).toEqual([]);
  const refused = await ask({ locale }, [["point_at", unknownTarget]], invented);
  expect(refused.final.text).toBe(fixedLine("line.cant_show", locale));
  const blind = await ask({ locale, page_context: undefined },
    [["point_at", unknownTarget]], invented);
  expect(blind.final.text).toBe(fixedLine("line.eye_off", locale));
});

it("keeps a true pointing claim and removes it without an action", async () => {
  const { ask } = await guideWorld();
  const line = "I'm pointing at the date field.";
  const { final } = await ask({ text: "Where do I enter that?", page_context: page },
    [["point_at", pointDate]], line);
  expect(final.text).toBe(line);
  expect(final.ui_actions).toEqual([point]);
  expect(final.suggestions ?? []).toEqual([]);
  expect((await ask({}, [], line)).final.text).not.toContain("pointing");
});

it("offers free choices and starts, stops or points for the actual page entity", async () => {
  const { ask, env, account } = await guideWorld();
  const menu = await ask({ text: "How do I count my deadline?" });
  expect(menu.provider.calls).toHaveLength(0);
  expect(menu.final.left_today).toBe(60);
  expect(menu.final.ui_actions).toEqual([]);
  expect(menu.final.suggestions).toHaveLength(2);
  const start = await ask({ route_choice: show, page_context: page });
  expect(start.provider.calls).toHaveLength(0);
  expect(start.final.ui_actions).toEqual([{ type: "walkthrough", id: "count_deadline", document_id: "doc_new" }]);
  const at = (id: string): PageContext => ({ ...page, entity: { kind: "document", id } });
  expect((await ask({ route_choice: show, page_context: at("doc_sum") })).final.ui_actions)
    .toEqual([{ type: "point", target: "letter.deadline_card" }]);
  await caseClient(account, env).create("documents", { id: "doc_none", kind: "letter", title: "Office acknowledgement",
    source: "email", status: "have" });
  expect((await ask({ route_choice: show, page_context: at("doc_none") })).final.text)
    .toBe(fixedLine("line.no_period", "en"));
  expect((await ask({ route_choice: show, page_context: at("doc_foreign") })).final.text)
    .toBe(fixedLine("line.not_in_case", "en"));
});

it("answers a real step question in at most three sentences without moving", async () => {
  const { ask } = await guideWorld();
  const { final, trace } = await ask({ text: "Which date do I use here?", page_context: page,
    walkthrough: { id: "count_deadline", step: "date" } }, [["navigate", tabHint]],
  "Use the date it arrived. Check your receipt. Choose that day. An extra sentence.");
  expect(trace).toContain("walkthrough_active:");
  expect(final.text).toBe("Use the date it arrived. Check your receipt. Choose that day.");
  expect(final.ui_actions ?? []).toEqual([]);
});

it("refuses a tool-level start on a counted letter with its tagged date", async () => {
  // Chosen show normally returns before the provider. Exercise the same gate at the tool boundary.
  const { env, account } = await guideWorld();
  const snap = await caseClient(account, env).snapshot();
  const ctx: ToolCtx = { snapshot: snap, masker: makeMasker(snap), now: NOW, ledger: new Ledger("2026-11-30"),
    locale: "en", scope: { page: "case", entity: null }, guide: {
      intent: { kind: "chosen", ...show }, origin: "sheet", hasPage: true, completed: new Set(),
      menu: null, actions: [], refusals: [], entityRefused: false,
    } };
  const result = startWalkthrough(countedWalk, ctx);
  expect(result.refusal).toBe("already_counted");
  expect(result.content).toMatch(/#ddl_sum 2026-12-14 \[d\d+\]/);
  expect(startWalkthrough({ ...countedWalk, document_id: "doc_new" }, ctx).actions)
    .toEqual([{ type: "walkthrough", id: "count_deadline", document_id: "doc_new" }]);
});

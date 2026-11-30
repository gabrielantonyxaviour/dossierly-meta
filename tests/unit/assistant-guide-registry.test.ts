import "./assistant-nolive";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TARGETS, TARGET_IDS, targetById } from "@/lib/assistant/registry/targets";
import { LIVE_DRAFT_KINDS, LIVE_WALKTHROUGH_IDS, WALKTHROUGHS } from "@/lib/assistant/registry/walkthroughs";
import { fixedLine } from "@/lib/assistant/fixed-lines";
import { routeFor } from "@/lib/assistant/registry/pages";
import { turnInputSchema, uiActionsSchema } from "@/lib/assistant/schema";
import { baseInput } from "./assistant-fixtures";

it("exposes only live, uniquely addressable controls with English captions", () => {
  expect(TARGET_IDS).toHaveLength(21);
  expect(new Set(TARGETS.map(t => t.id)).size).toBe(TARGETS.length);
  expect(TARGETS.filter(t => t.since === "s2").map(t => t.id)).toEqual(TARGET_IDS);
  for (const t of TARGETS) {
    expect(t.id).toMatch(/^[a-z_]+(\.[a-z_]+)*$/);
    expect(t.id).not.toMatch(/pay|upgrade|delet|eras|remov|sign_in|login|consent/);
    expect(t.captionKey).toBe(`assistant.target.${t.id}`);
    expect(fixedLine(t.captionKey, "en")).not.toBe(t.captionKey);
  }
});

it("keeps every step inside registered pages and ends at the manual outside step", () => {
  expect(LIVE_DRAFT_KINDS).toEqual([]);
  expect(WALKTHROUGHS.filter(w => w.live).map(w => w.id)).toEqual(LIVE_WALKTHROUGH_IDS);
  for (const w of WALKTHROUGHS) {
    expect(w.steps.length).toBeLessThanOrEqual(12);
    expect(new Set(w.steps.map(s => s.id)).size).toBe(w.steps.length);
    for (const key of [w.titleKey, ...w.stops.map(s => s.sayKey), ...w.steps.map(s => s.sayKey)])
      expect(fixedLine(key, "en"), key).not.toBe(key);
    for (const stop of w.stops) if (stop.target) expect(targetById(stop.target)).toBeDefined();
    for (const s of w.steps) {
      if ("target" in s.done) expect(targetById(s.done.target)).toBeDefined();
      for (const when of s.when ?? []) if ("value" in when) expect(targetById(when.value)?.field).toBeTruthy();
      if (s.target) {
        expect(targetById(s.target)).toBeDefined();
        if (w.live) expect(targetById(s.target)?.since).toBe("s2");
      }
      const paths = [s.route, s.done.kind === "route" ? s.done.pattern : undefined].filter(Boolean);
      for (const route of paths) expect(route).toMatch(/^\/app\/[a-z/:_?=]+$/);
      if (s.done.kind === "event")
        expect(s.done.name).toMatch(/^(delivery\.(route|inbox|done)|saved:confirm_delivery|draft\.(ready|copied))$/);
      if (s.outside) {
        expect(s).toBe(w.steps.at(-1));
        expect(s).toMatchObject({ target: null, done: { kind: "manual" } });
      }
    }
  }
  expect(WALKTHROUGHS[0]!.steps.find(s => s.id === "count")).toMatchObject({
    target: "letter.delivery.count", done: { kind: "event", name: "saved:confirm_delivery" },
  });
});

it("keeps registry runtime imports local", () => {
  for (const file of ["pages", "targets", "walkthroughs", "labels"]) {
    const text = readFileSync(`src/lib/assistant/registry/${file}.ts`, "utf8");
    expect(text.match(/^import (?!type).*from "(?!\.\/pages")/gm)).toBeNull();
  }
});

it("rejects malformed routes, action ordering, future targets and unknown steps", () => {
  const nav = { type: "navigate", page: "letter", route: "/app/case/documents/doc_new" };
  const point = { type: "point", target: "letter.delivery.date" };
  expect(uiActionsSchema.safeParse([nav, point]).success).toBe(true);
  for (const list of [[point, nav], [point, point], [{ ...nav, page: "case" }], [{ ...nav, route: "//external" }],
    [{ ...nav, route: nav.route + "?tab=pay" }], [{ ...point, target: "letter.draft.copy" }]])
    expect(uiActionsSchema.safeParse(list).success).toBe(false);
  expect(routeFor("letter", { id: "../../a" })).toBeNull();
  expect(routeFor("case", { tab: "dates" })).toBe("/app/case?tab=dates");
  expect(turnInputSchema.safeParse(baseInput({ walkthrough: { id: "count_deadline", step: "send" } })).success)
    .toBe(false);
});

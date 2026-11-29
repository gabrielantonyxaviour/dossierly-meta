import "./assistant-nolive";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAGE_LABELS_EN, STAGE_EN, STAGE_KEYS } from "@/lib/assistant/registry/labels";
import { PAGE_IDS, PAGES, pageForPath } from "@/lib/assistant/registry/pages";
import { fixedLine, LINE_KEYS } from "@/lib/assistant/fixed-lines";
import { blockSchema, parseBlocks } from "@/lib/assistant/schema";

describe("page registry", () => {
  it("has exactly the pages the screens send, each with a title key and three prompt keys", () => {
    expect([...PAGE_IDS]).toEqual(["home", "case", "letter", "deadline", "residence", "people", "look", "stay", "plan", "settings", "notifications", "help", "other"]);
    for (const id of PAGE_IDS) {
      expect(PAGES[id].titleKey).toBe(`assistant.page.${id}`);
      expect(PAGES[id].promptKeys).toEqual([1, 2, 3].map((n) => `assistant.prompt.${id}.${n}`));
      for (const key of [PAGES[id].titleKey, ...PAGES[id].promptKeys]) expect(PAGE_LABELS_EN[key], key).toBeTruthy();
    }
  });

  it("maps a path to its page, ignoring query, hash and a trailing slash", () => {
    const at = pageForPath;
    expect(at("/app")).toBe("home");
    expect(at("/app/case")).toBe("case");
    expect(at("/app/case?tab=documents")).toBe("case");
    expect(at("/app/case/documents/doc_1")).toBe("letter");
    expect(at("/app/case/deadlines/ddl_1/")).toBe("deadline");
    expect(at("/app/residence/waiting#top")).toBe("residence");
    expect(at("/app/people")).toBe("people");
    expect(at("/app/look")).toBe("look");
    expect(at("/app/letters")).toBe("look");
    expect(at("/app/stay")).toBe("stay");
    expect(at("/app/plan")).toBe("plan");
    expect(at("/app/settings")).toBe("settings");
    expect(at("/app/connections")).toBe("settings");
    expect(at("/app/notifications")).toBe("notifications");
    expect(at("/app/help")).toBe("help");
    for (const other of ["/app/mos-sheet", "/app/visit-plan", "/app/case/documents", "/app/case/documents/a/b", "/elsewhere", ""]) {
      expect(at(other), other).toBe("other");
    }
  });

  it("is safe to import in the browser: no imports at all", () => {
    const source = readFileSync("src/lib/assistant/registry/pages.ts", "utf8");
    expect(source.match(/^import .*$/gm) ?? []).toEqual([]);
  });

  it("resolves a fixed line from the messages when there is one and from English when there is not", () => {
    expect(fixedLine(LINE_KEYS.boundary, "en")).toMatch(/^I can't tell you what to do/);
    expect(fixedLine("assistant.page.letter", "uk")).not.toBe("assistant.page.letter");
    expect(fixedLine("assistant.unknown", "ta")).toBe("assistant.unknown");
    for (const key of STAGE_KEYS) expect(STAGE_EN[key]).toBeTruthy();
  });
});

describe("block schema", () => {
  it("drops an unknown or malformed block and keeps the rest", () => {
    const good = { type: "letter", documentId: "doc_1", from: "Urząd" };
    expect(parseBlocks([good, { type: "chart", rows: [] }, { type: "countdown", deadlineId: "x" }, "no", null])).toEqual([good]);
    expect(parseBlocks("not a list")).toEqual([]);
    expect(blockSchema.safeParse({ type: "case_items", items: [{ collection: "tasks", id: "t1", title: "Do it" }] }).success).toBe(true);
    expect(blockSchema.safeParse({ type: "law_quote", act: "KPA", article: "57", text: "x", sourceUrl: "not a url" }).success).toBe(false);
  });
});

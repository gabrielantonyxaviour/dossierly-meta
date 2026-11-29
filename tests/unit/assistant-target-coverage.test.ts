import "./assistant-nolive";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { TARGETS, targetById } from "@/lib/assistant/registry/targets";

const CONTRACT_B_TARGETS_PENDING = false;
it.skipIf(CONTRACT_B_TARGETS_PENDING)("finds every live target as a quoted literal in its registered source", () => {
  for (const t of TARGETS.filter(t => t.since === "s2")) {
    const src = readFileSync(t.file, "utf8");
    expect(['"', "'", "`"].some(q => src.includes(q + t.id + q)), `${t.file}: ${t.id}`).toBe(true);
  }
  expect(readFileSync("src/components/app/case/LetterDelivery.tsx", "utf8"))
    .toMatch(/["'`]letter\.deadline_card["'`]/);
});

it("accepts only registered literal targets in components", () => {
  function visit(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) visit(path);
      else if (/\.tsx?$/.test(path)) {
        const source = readFileSync(path, "utf8");
        const literal = /data-assist-target["']?\s*(?:=|:|,)\s*\{?\s*["'`]([^"'`]+)["'`]/g;
        for (const hit of source.matchAll(literal))
          expect(targetById(hit[1]!), `${path}: ${hit[1]}`).toBeDefined();
      }
    }
  }
  visit("src/components");
});

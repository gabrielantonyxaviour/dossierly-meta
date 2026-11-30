import "./assistant-nolive";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("keeps retired speech models and the legacy HTTP speech endpoint out of src", () => {
  const root = join(process.cwd(), "src");
  const retired = /gpt-4o-|whisper-1|\btts-1\b|\/v1\/audio\/speech/i;
  const matches = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .filter(path => retired.test(readFileSync(path, "utf8")));
  expect(matches).toEqual([]);
});

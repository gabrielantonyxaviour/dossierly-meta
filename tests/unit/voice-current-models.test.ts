import "./assistant-nolive";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfigFileTextToJson } from "typescript";
import { capabilityProviders } from "@/lib/voice/providers";
import { CAPS } from "@/lib/voice/providers/chain";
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

it("keeps defaults and Worker model settings clear of shutdowns within thirty days", () => {
  const { config, error } = parseConfigFileTextToJson("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
  expect(error).toBeUndefined();
  const retiring: [RegExp, string][] = [
    [/^(?:tts-1|gpt-4o-mini-tts)(?:-|$)/, "2027-01-06"],
    [/^(?:gpt-realtime(?:-mini)?$|gpt-4o-(?:mini-)?realtime|gpt-audio(?:-mini)?$|gpt-4o-audio)/, "2027-01-20"],
    [/^(?:whisper-1|gpt-4o-(?:mini-)?transcribe)(?:-|$)/, "2027-02-26"],
    [/^gemini-(?:2\.5-flash-preview-tts|3\.1-flash-tts-preview)$/, "2026-12-18"],
  ];
  for (const { vars } of [config, ...Object.values(config.env)] as { vars: Record<string, string> }[]) {
    const models = Object.entries(vars).filter(([key]) => /(?:STT|TTS|ASR).*MODEL$/.test(key)).map(([, id]) => id);
    for (const cap of CAPS) {
      for (const adapter of Object.values(capabilityProviders(vars, cap))) {
        models.push(adapter.model);
        if ("batchModel" in adapter) models.push(adapter.batchModel);
      }
    }
    const horizon = Date.now() + 30 * 86_400_000;
    expect(models.filter(id => retiring.some(([pattern, end]) => pattern.test(id) && Date.parse(end) <= horizon)))
      .toEqual([]);
  }
});

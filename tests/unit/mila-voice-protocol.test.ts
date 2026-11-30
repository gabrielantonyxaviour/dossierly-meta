import "./assistant-nolive";
import { expect, it } from "vitest";
import { LANG_NAME, VOICE_LANGS } from "@/lib/voice/protocol";
import { agentSystem } from "@/lib/voice/server/prompts";

it("names every voice language and asks for Ukrainian on Ukrainian calls", () => {
  for (const lang of [...VOICE_LANGS, "pl"]) expect(LANG_NAME[lang]).toBeTruthy();
  expect(agentSystem("uk", "agent")).toContain("Speak Ukrainian");
  expect(LANG_NAME.ru).toBe("Russian");
});

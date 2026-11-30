import "./assistant-nolive";
import { expect, it } from "vitest";
import { providerAllowed } from "@/lib/model/gate";
import { resolveRole } from "@/lib/model/roles";
import { SPEECH_PROVIDERS } from "@/lib/voice/providers/chain";

it.each(["user", "demo", "eval"] as const)("limits every voice provider to speech for %s", origin => {
  for (const name of SPEECH_PROVIDERS) {
    for (const role of ["asr", "stt", "tts"]) expect(providerAllowed(name, origin, role)).toBe(true);
    for (const role of [undefined, "agent", "draft", "search", "interpret"]) {
      expect(providerAllowed(name, origin, role)).toBe(false);
    }
    expect(resolveRole("agent", { MODEL_AGENT_PROVIDER: name }, origin).provider)
      .toBe(origin === "user" ? "anthropic" : "meta");
  }
  for (const host of ["api.openai.com", "api.sarvam.ai", "generativelanguage.googleapis.com", "api.elevenlabs.io"]) {
    expect(() => resolveRole("agent", { MODEL_AGENT_BASE_URL: "https://" + host }, origin))
      .toThrowError(expect.objectContaining({ code: "provider_blocked" }));
  }
});

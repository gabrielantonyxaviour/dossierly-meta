import { describe, expect, it, vi } from "vitest";
import { TTS_USER_ERROR, TURN_USER_ERROR, userVoiceError } from "@/lib/voice/server/user-errors";
import { ModelError } from "@/lib/model/types";

describe("voice errors shown to a person", () => {
  it("never passes a provider's own message through", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const provider = new Error("Speech output rejected the key: payment_issue");
    expect(userVoiceError(provider, TTS_USER_ERROR, () => false)).toBe(TTS_USER_ERROR);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("keeps our own plain messages (model errors, the daily voice cap)", () => {
    const own = new ModelError("You've reached today's limit. Try again tomorrow.", "over_budget", 429);
    expect(userVoiceError(own, TURN_USER_ERROR, (e) => e instanceof ModelError)).toBe(own.message);
    const cap = Object.assign(new Error("Voice is paused for today."), { code: "tts_cap" });
    expect(userVoiceError(cap, TTS_USER_ERROR, (e) => (e as { code?: string }).code === "tts_cap")).toBe("Voice is paused for today.");
  });
});

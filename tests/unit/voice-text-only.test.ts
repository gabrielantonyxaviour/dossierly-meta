import "./assistant-nolive";
import { statusRequest } from "./helpers/status-request";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as status } from "@/app/api/status/route";
import { POST as start } from "@/app/api/voice/session/route";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import { textOnlyLanguages } from "@/lib/voice/languages";
import { sessionLanguage } from "@/lib/voice/server/issue";
import { routeVoice } from "@/lib/voice/server/route";
import { signTicket } from "@/lib/voice/token";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("voice language availability", () => {
  it("advertises the configured language list, with an empty default", async () => {
    expect(textOnlyLanguages({})).toEqual([]);
    const env = freshLocalEnv({ VOICE_TEXT_ONLY_LANGS: " Ta, uk,ta, " });
    vi.spyOn(environment, "getEnv").mockReturnValue(env);
    expect((await (await status(await statusRequest(env, "guest"))).json()).voice.textOnly).toEqual(["ta", "uk"]);
    expect(() => sessionLanguage(env, "ta")).toThrowError(expect.objectContaining({ code: "voice_lang_text_only" }));
    expect(sessionLanguage(env, "ta", "hi")).toBe("hi");
  });

  it("returns a 409 before issuing a ticket for a text-only language", async () => {
    const env = freshLocalEnv({ VOICE_TEXT_ONLY_LANGS: "ta" });
    vi.spyOn(environment, "getEnv").mockReturnValue(env);
    const user = "text-only-reader";
    await createAccountUser(env, user, "device");
    const request = new Request(env.APP_URL + "/api/voice/session", {
      method: "POST", headers: { cookie: (await sessionCookie(user, env)).split(";")[0] },
      body: JSON.stringify({ mode: "counter", lang: "ta" }),
    });
    const response = await start(request);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.any(String), code: "voice_lang_text_only" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses an existing ticket when the language becomes text-only", async () => {
    const env = {
      SESSION_SECRET: "unit-ticket-fixture", VOICE_TEXT_ONLY_LANGS: "ta",
      VOICE_DO: { idFromName: vi.fn(), get: vi.fn() },
    };
    const sid = "test-session";
    const ticket = await signTicket(env.SESSION_SECRET, {
      u: "text-only-reader", s: sid, m: "agent", l: "ta", e: Date.now() + 60_000,
    });
    const req = new Request(`https://voice.test/api/voice/ws/${sid}?t=${encodeURIComponent(ticket)}`, {
      headers: { upgrade: "WebSocket" },
    });
    expect((await routeVoice(req, env))?.status).toBe(409);
    expect(env.VOICE_DO.get).not.toHaveBeenCalled();
  });
});

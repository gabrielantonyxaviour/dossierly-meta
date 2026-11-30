import "./assistant-nolive";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/voice/say/route";
import * as environment from "@/lib/server/env";
import { listLedger } from "@/lib/server/ledger";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import { ttsCharsToday } from "@/lib/voice/server/tts-budget";

const account = "prepare-voice-reader";
const phrase = { text: "Dzień dobry.", lang: "pl" };
let env: environment.Env;
let cookie: string;
let origin: string;

function say(body: object = phrase, headers: Record<string, string> = {}) {
  return POST(new Request(origin + "/api/voice/say", {
    method: "POST", headers: { "content-type": "application/json", origin, cookie, ...headers },
    body: JSON.stringify(body),
  }));
}

describe("Prepare phrase speech", () => {
  beforeEach(async () => {
    env = freshLocalEnv({ VOICE_TTS_PROVIDER: "elevenlabs", ELEVENLABS_API_KEY: "fixture" });
    vi.spyOn(environment, "getEnv").mockReturnValue(env);
    origin = new URL(env.APP_URL).origin;
    await createAccountUser(env, account, "device");
    cookie = (await sessionCookie(account, env)).split(";")[0];
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("requires a signed-in user and checks the request origin", async () => {
    expect((await say(phrase, { cookie: "" })).status).toBe(401);
    expect((await say(phrase, { origin: "https://foreign.example" })).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { text: "", lang: "pl" }, { text: " ", lang: "pl" }, { text: "x".repeat(201), lang: "pl" },
    { text: "Hello", lang: "xx" }, { ...phrase, voice: "official" },
  ])("validates the phrase and language", async body => {
    const response = await say(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_request" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns playable WAV and records a single reservation and ledger entry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([7, 0, 5, 0]))));
    const response = await say();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    const buffer = await response.arrayBuffer();
    expect(new TextDecoder().decode(buffer.slice(0, 4))).toBe("RIFF");
    expect(new DataView(buffer).getUint32(24, true)).toBe(16000);
    expect([...new Uint8Array(buffer.slice(44))]).toEqual([7, 0, 5, 0]);
    expect(await ttsCharsToday(env)).toMatchObject({ used: phrase.text.length });
    const { entries } = await listLedger(env, account);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "model", action: "allowed", what: "eleven_v4_turbo", bytes: 4 });
  });

  it("refuses the twenty-first request in a minute before contacting the provider", async () => {
    const synthesis = vi.fn(async () => new Response(new Uint8Array([0, 0])));
    vi.stubGlobal("fetch", synthesis);
    for (let i = 0; i < 20; i++) expect((await say()).status).toBe(200);
    const refused = await say();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(synthesis).toHaveBeenCalledTimes(20);
  });

  it("returns the TTS cap error before a provider request", async () => {
    env.ELEVENLABS_DAILY_CHAR_CAP = "1";
    const response = await say();
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: "tts_cap" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

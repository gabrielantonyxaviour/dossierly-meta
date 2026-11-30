import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/asr/route";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser, sessionCookie } from "@/lib/server/session";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(["elevenlabs", "openai,elevenlabs"])("returns 200 and an empty transcript for silence via %s", async chain => {
  const env = freshLocalEnv({ VOICE_STT_CHAIN: chain, OPENAI_API_KEY: "fixture", ELEVENLABS_API_KEY: "fixture" });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const http = vi.fn(async () => Response.json({ text: " ", languages: [] }));
  vi.stubGlobal("fetch", http);
  await createAccountUser(env, "dictation-fixture", "device");
  const cookie = (await sessionCookie("dictation-fixture", env)).split(";")[0];
  const wav = Buffer.alloc(32_044);
  wav.write("RIFF....WAVE");
  const response = await POST(new Request(env.APP_URL + "/api/asr", {
    method: "POST", headers: { cookie }, body: JSON.stringify({ audio: wav.toString("base64"), lang: "en" }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: "done", text: "" });
  expect(http).toHaveBeenCalledTimes(chain.split(",").length);
});

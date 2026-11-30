import { z } from "zod";
import { openAiBatchModel, resolveRole, type EnvLike } from "../../model/roles";
import { ModelError } from "../../model/types";
import { upstreamError } from "./http-failure";
import { OpenAiRealtime } from "./openai-live";
import type { FetchLike, SttProvider } from "./types";
import { transcriptionHints } from "./transcription-hints";

const transcript = z.object({
  text: z.string(),
  languages: z.array(z.object({ code: z.string() })),
});
const MAX_FILE_BYTES = 25_000_000;

export function openaiStt(env: EnvLike, upgradeFetch: FetchLike = fetch): SttProvider {
  const cfg = resolveRole("asr", env);
  const batchModel = openAiBatchModel(env);
  if (cfg.provider !== "openai") throw new ModelError("Speech provider mismatch", "provider_blocked", 403);
  return {
    name: "openai", model: cfg.model, batchModel, configured: !!cfg.apiKey,
    async transcribe(clip, f = fetch) {
      if (!cfg.apiKey) throw new ModelError("Speech service is not configured", "no_key", 503);
      if (!clip.bytes.length || clip.bytes.length > MAX_FILE_BYTES) {
        throw new ModelError("Invalid audio file size", "bad_request", 400);
      }
      const form = new FormData();
      form.set("model", batchModel);
      const hints = transcriptionHints(clip.lang ? [clip.lang] : [], clip.keyterms ?? []);
      for (const lang of hints.languages) form.append("languages[]", lang);
      for (const term of hints.keywords) form.append("keywords[]", term);
      form.set("prompt", hints.prompt);
      const type = clip.format === "wav" ? "audio/wav" : "audio/mpeg";
      form.set("file", new Blob([new Uint8Array(clip.bytes).buffer], { type }), `audio.${clip.format}`);
      const res = await f(`${cfg.baseUrl}/v1/audio/transcriptions`, {
        method: "POST", headers: { Authorization: `Bearer ${cfg.apiKey}` }, body: form, signal: clip.signal,
      });
      if (!res.ok) {
        if (res.status === 429) {
          throw await upstreamError(res, new ModelError("Speech service is busy", "rate_limited", 429));
        }
        await res.body?.cancel().catch(() => undefined);
        if ([401, 403].includes(res.status)) throw new ModelError("Speech service is offline", "no_key", 503);
        throw new ModelError("Speech service returned an error", "provider_unavailable", res.status);
      }
      const result = transcript.safeParse(await res.json().catch(() => null));
      if (!result.success) throw new ModelError("Invalid speech service response", "model_error", 502);
      return { text: result.data.text.trim(), model: batchModel, language: result.data.languages[0]?.code ?? null };
    },
    live: (options, handlers, userId) => new OpenAiRealtime(cfg, env, options, handlers, userId, upgradeFetch),
  };
}

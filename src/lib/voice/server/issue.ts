import { voiceConfig } from "../providers/override";
/* Mints session tickets for authenticated callers (Next route handlers). */
import { caseClient } from "../../case/client";
import type { Env } from "../../server/env";
import { ApiError } from "../../server/http";
import { VOICE_LANGS, type VoiceMode } from "../protocol";
import { getTtsProvider } from "../providers";
import { TEXT_ONLY_MESSAGE, textOnlyLanguages } from "../languages";
import { assistantEnabled, guideEnabled } from "../../assistant/flag";
import { chatClient } from "../../assistant/chat-client";
import { notInCase } from "../../assistant/store";
import { SAMPLE_USER_ID } from "../../server/session";
import { callContextSchema, signTicket } from "../token";

const TICKET_TTL_MS = 2 * 60_000;

export function voiceLang(pref: string | null | undefined, requested?: string): string {
  const ok = (l?: string | null) => !!l && ((VOICE_LANGS as readonly string[]).includes(l) || l === "pl");
  if (ok(requested)) return requested!;
  if (ok(pref)) return pref!;
  return "en";
}

export function sessionLanguage(env: Env, pref?: string | null, requested?: string): string {
  const lang = voiceLang(pref, requested);
  if (textOnlyLanguages(env).includes(lang)) throw new ApiError(409, TEXT_ONLY_MESSAGE, "voice_lang_text_only");
  return lang;
}

export function sessionId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

export async function issueBrowserTicket(
  env: Env, userId: string, mode: VoiceMode, opts: {
    accountId: string; lang?: string; script?: string; threadId?: unknown; page?: unknown;
  },
) {
  let mila;
  if (mode === "agent" && await assistantEnabled(env, opts)) {
    const context = callContextSchema.parse({ threadId: opts.threadId ?? undefined, page: opts.page ?? undefined });
    const sample = userId === SAMPLE_USER_ID;
    if (context.threadId) {
      if (sample) throw notInCase();
      await chatClient(userId, env).get(context.threadId);
    }
    mila = { ...context, sample, guide: await guideEnabled(env, opts).catch(() => false) };
  }
  let pref: string | null = null;
  try {
    pref = (await caseClient(userId, env).snapshot()).profile.preferredLanguage;
  } catch {
    /* default language */
  }
  const lang = sessionLanguage(env, pref, opts.lang);
  if (!env.SESSION_SECRET) throw new ApiError(503, "Voice sessions are not configured", "voice_unconfigured");
  if (!getTtsProvider((await voiceConfig(env)).env, "CALL", lang).configured) {
    throw new ApiError(503, "Speech output is not configured", "tts_unconfigured");
  }
  const s = sessionId();
  const ticket = await signTicket(env.SESSION_SECRET, {
    mila, u: userId, s, m: mode, l: lang, e: Date.now() + TICKET_TTL_MS, ...(opts.script ? { r: opts.script } : {}),
  });
  return { sessionId: s, lang, path: `/api/voice/ws/${s}?t=${encodeURIComponent(ticket)}` };
}

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { localEnv } from "./local";

/* Structural bindings: keep Next's DOM typings free of @cloudflare/workers-types. */
export interface D1Prepared {
  bind(...values: unknown[]): D1Prepared;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface D1Like {
  prepare(sql: string): D1Prepared;
  batch(statements: D1Prepared[]): Promise<unknown[]>;
}
export interface KVLike {
  list?(opts: { prefix: string; cursor?: string }): Promise<{
    keys: { name: string }[]; list_complete: boolean; cursor?: string;
  }>;
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}
export interface R2Like {
  list?(opts: { prefix: string; cursor?: string }): Promise<{
    objects: { key: string }[]; truncated: boolean; cursor?: string;
  }>;
  put(key: string, value: ArrayBuffer | Uint8Array | string): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string | string[]): Promise<void>;
}
export interface DOStubLike {
  fetch(input: string | Request, init?: RequestInit): Promise<Response>;
}
export interface DONamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DOStubLike;
}
export interface WorkflowLike {
  create(opts?: { id?: string; params?: unknown }): Promise<{ id: string }>;
}

type VoiceVars = Partial<Record<
  | `VOICE_${Uppercase<import("../voice/providers/chain").Capability>}_CHAIN${string}`
  | `VOICE_${Uppercase<import("../voice/providers/chain").SpeechProviderName>}_${string}`
  | "VOICE_INR_PER_USD", string>>;

export type Env = VoiceVars & {
  DB: D1Like;
  CACHE: KVLike;
  BLOBS: R2Like;
  USER_DO: DONamespaceLike;
  CASE_DO?: DONamespaceLike;
  PREPARE_FALLBACK?: WorkflowLike;
  LETTER_PIPELINE?: WorkflowLike;
  NIGHTLY_WATCH?: WorkflowLike;
  /* secrets (empty string when unset) */
  /** Meta Model API key; per-role overrides name another env var through MODEL_<ROLE>_KEY_ENV. */
  MODEL_API_KEY: string;
  /** Anthropic API key (the default for roles routed to Claude; MODEL_<ROLE>_KEY_ENV can name another variable). */
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENAI_STT_LIVE_MODEL?: string;
  OPENAI_STT_MODEL?: string;
  OPENAI_TTS_MODEL?: string;
  OPENAI_VOICE_AGENT?: string;
  OPENAI_VOICE_OFFICIAL?: string;
  VOICE_TEXT_ONLY_LANGS?: string;
  VOICE_STT_CHAIN?: string;
  VOICE_TTS_CHAIN?: string;
  GEMINI_API_KEY?: string;
  GEMINI_STT_MODEL?: string;
  GEMINI_STT_LIVE_MODEL?: string;
  GEMINI_TTS_MODEL?: string;
  GEMINI_VOICE_AGENT?: string;
  GEMINI_VOICE_OFFICIAL?: string;
  SARVAM_API_KEY?: string;
  VOICE_STT_PROVIDER?: string;
  VOICE_TTS_PROVIDER?: string;
  /** Deprecated deployment setting. User content is always blocked from Meta. */
  META_USER_CONTENT?: string;
  /** ElevenLabs key: speech to text (Scribe) and text to speech. Voice routing and caps: docs/models.md. */
  ELEVENLABS_API_KEY?: string;
  ELEVENLABS_VOICE_ID?: string;
  ELEVENLABS_OFFICIAL_VOICE_ID?: string;
  ELEVENLABS_TTS_MODEL?: string;
  /** Hard daily ceiling on text-to-speech characters (default 4000). */
  ELEVENLABS_DAILY_CHAR_CAP?: string;
  MODEL_ASR_MODEL?: string;
  MODEL_ASR_PROVIDER?: string;
  BRIDGE_SECRET: string;
  SESSION_SECRET: string;
  RESEND_API_KEY?: string;
  /** Bare verified sender selected for this environment. QA may use the shared mail service. */
  EMAIL_FROM?: string;
  COMPOSIO_API_KEY?: string;
  COMPOSIO_PROJECT_ID?: string;
  COMPOSIO_GMAIL_AUTH_CONFIG_ID?: string;
  COMPOSIO_OUTLOOK_AUTH_CONFIG_ID?: string;
  COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID?: string;
  COMPOSIO_MICROSOFTCALENDAR_AUTH_CONFIG_ID?: string;
  COMPOSIO_GMAIL_DISABLED_REASON?: string;
  COMPOSIO_GMAIL_TEST_USERS?: string;
  /** Comma-separated verified emails allowed into /admin; replaces the built-in default list when set. */
  ADMIN_EMAILS?: string;
  DODO_PAYMENTS_API_KEY: string;
  DODO_WEBHOOK_KEY: string;
  JUDGE_CODE: string;
  /* plain vars */
  DODO_ENV: "test_mode" | "live_mode";
  DODO_PRODUCT_CASE_PASS: string;
  DODO_PRODUCT_CREDITS_10: string;
  DODO_PRODUCT_CREDITS_25: string;
  DODO_PRODUCT_FAMILY: string;
  DODO_PRODUCT_ONE_CASE: string;
  /** Dodo discount code applied to One case for founding seats; defaults to FOUNDING100. */
  DODO_FOUNDING_CODE?: string;
  DODO_PRODUCT_HOUSEHOLD_YEAR: string;
  APP_URL: string;
  APP_ENV: "local" | "preview" | "production";
  /** "1" switches every model call off (set as a secret or var; see docs/BUILD.md). */
  MODELS_DISABLED?: string;
  /** Mila, the in-app assistant: "off" (default), "allow" (only ASSISTANT_ALLOW) or "on". See src/lib/assistant/flag.ts. */
  ASSISTANT_MODE?: string;
  ASSISTANT_GUIDE?: string;
  /** Shared allow list for the assistant and guide switches. */
  ASSISTANT_ALLOW?: string;
  /** Optional override of the assistant's daily model-spend sub-cap in USD (default 1.5). */
  ASSISTANT_DAILY_USD_CAP?: string;
  /** Password of the view-only Umami user that can read Dossierly's website stats (admin analytics). */
  UMAMI_DOSSIERLY_READER?: string;
};

const STRING_KEYS = [
  "MODEL_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "BRIDGE_SECRET", "SESSION_SECRET",
  "DODO_PAYMENTS_API_KEY", "DODO_WEBHOOK_KEY", "JUDGE_CODE", "DODO_PRODUCT_CASE_PASS",
  "DODO_PRODUCT_CREDITS_10", "DODO_PRODUCT_CREDITS_25", "DODO_PRODUCT_FAMILY", "DODO_PRODUCT_ONE_CASE", "DODO_FOUNDING_CODE", "DODO_PRODUCT_HOUSEHOLD_YEAR", "APP_URL",
  "RESEND_API_KEY", "EMAIL_FROM", "ADMIN_EMAILS", "ASSISTANT_MODE", "ASSISTANT_GUIDE", "ASSISTANT_ALLOW",
  "COMPOSIO_API_KEY", "COMPOSIO_PROJECT_ID", "COMPOSIO_GMAIL_AUTH_CONFIG_ID", "COMPOSIO_OUTLOOK_AUTH_CONFIG_ID", "COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID", "COMPOSIO_MICROSOFTCALENDAR_AUTH_CONFIG_ID", "COMPOSIO_GMAIL_DISABLED_REASON", "COMPOSIO_GMAIL_TEST_USERS",
  "UMAMI_DOSSIERLY_READER",
] as const;

function readCloudflare(): Partial<Env> | null {
  try {
    const env = getCloudflareContext().env as unknown as Partial<Env> | undefined;
    return env && env.DB ? env : null;
  } catch {
    return null;
  }
}

/** Bindings inside Workers; process.env plus in-memory stubs under `next dev` and vitest. */
export function getEnv(): Env {
  const cf = readCloudflare();
  if (!cf) return localEnv();
  const out = { ...cf } as Record<string, unknown>;
  for (const k of STRING_KEYS) if (typeof out[k] !== "string") out[k] = "";
  out.DODO_ENV = /^live/.test(String(out.DODO_ENV)) ? "live_mode" : "test_mode";
  out.APP_ENV = out.APP_ENV ?? "production";
  return out as unknown as Env;
}

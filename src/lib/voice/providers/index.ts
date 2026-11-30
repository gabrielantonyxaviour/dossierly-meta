import { adapterProvider, type EnvLike } from "../../model/roles";
import { parseChain, SPEECH_PROVIDERS, type Capability, type Feature, type SpeechProviderName } from "./chain";
import { chainRun, chainStream, type RunClock } from "./deadline";
import { transcribeChain } from "./clip-chain";
import { elevenStt, elevenTts } from "./elevenlabs";
import { geminiStt, geminiTts } from "./gemini";
import { chainLive } from "./live-chain";
import { openaiStt, openaiTts } from "./openai";
import { voiceConfig } from "./override";
import { providerStatus, skipReason } from "./selection";
import { sarvamStt, sarvamTts } from "./sarvam";
import { ttsChainSession } from "./tts-chain";
import type { SpeechClip, SttProvider, TtsProvider, TtsSession, FetchLike } from "./types";

const sttFactories = { openai: openaiStt, gemini: geminiStt, elevenlabs: elevenStt, sarvam: sarvamStt };
const ttsFactories = { openai: openaiTts, gemini: geminiTts, elevenlabs: elevenTts, sarvam: sarvamTts };

function adapters<T>(env: EnvLike, factories: Record<SpeechProviderName, (e: EnvLike) => T>) {
  return Object.fromEntries(SPEECH_PROVIDERS.map(name =>
    [name, factories[name](Object.assign(Object.create(env ?? null), { [adapterProvider]: name }))],
  )) as Record<SpeechProviderName, T>;
}

export function capabilityProviders(env: EnvLike, cap: Capability) {
  return cap.startsWith("stt") ? adapters(env, sttFactories) : adapters(env, ttsFactories);
}

function availability<T extends SttProvider | TtsProvider>(cap: Capability, providers: T[], lang: string) {
  const status = providers.map(p => providerStatus(p, cap, [lang]));
  const eligible = providers.filter(p => !skipReason(cap, p, lang === "auto" ? [] : [lang]));
  const primary = eligible.find(p => providerStatus(p, cap, [lang]).ok) ?? eligible[0] ?? providers[0];
  return { configured: !!eligible.length, primary, status };
}

export function getSttProvider(env: EnvLike, lang = "auto") {
  const all = adapters(env, sttFactories);
  const { names, warning } = parseChain(env, "stt", lang, "DICTATION");
  const { configured, primary, status } = availability("stt", names.map(n => all[n]), lang);
  return {
    name: primary.name, model: primary.model, batchModel: primary.batchModel, status, configured, warning,
    transcribe: (clip: SpeechClip, f?: FetchLike) => chainRun(clip.signal, async run => {
      const config = await voiceConfig(env);
      run.signal.throwIfAborted();
      const providers = adapters(config.env, sttFactories);
      const chain = parseChain(config.env, "stt", clip.lang, "DICTATION");
      return transcribeChain(config.env, chain.names.map(n => providers[n]), clip, f, run);
    }),
    live: (...[opts, handlers, userId]: Parameters<SttProvider["live"]>) => chainLive(env, async () => {
      const config = await voiceConfig(env);
      const providers = adapters(config.env, sttFactories);
      const chain = parseChain(config.env, "stt_stream", opts.lang ?? opts.languageBias[0], "CALL");
      return chain.names.map(n => providers[n]);
    }, opts, handlers, userId),
  };
}

export function getTtsProvider(env: EnvLike, feature: Feature = "READ", lang = "auto") {
  const cap = feature === "CALL" ? "tts_stream" : "tts";
  const all = adapters(env, ttsFactories);
  const chain = (language: string) => parseChain(env, cap, language, feature).names.map(n => all[n]);
  const { configured, primary, status } = availability(cap, chain(lang), lang);
  const openSession = (): TtsSession => {
    const sessions = new Map<object | undefined, ReturnType<typeof ttsChainSession>>();
    const closed = new AbortController();
    return {
      close() { closed.abort(); for (const s of sessions.values()) s.close(); sessions.clear(); },
      stream(input) {
        const parent = input.signal ? AbortSignal.any([closed.signal, input.signal]) : closed.signal;
        return chainStream(parent, run => stream(input, run));
      },
    };

    async function* stream(input: Parameters<TtsSession["stream"]>[0], run: RunClock) {
      const config = await voiceConfig(env);
      run.signal.throwIfAborted();
      let session = sessions.get(config.revision);
      if (!session) {
        const providers = adapters(config.env, ttsFactories);
        const forLanguage = (l: string) => parseChain(config.env, cap, l, feature).names.map(n => providers[n]);
        session = ttsChainSession(config.env, forLanguage, cap, feature);
        sessions.set(config.revision, session);
      }
      yield* session.stream(input, run);
    }
  };
  return {
    name: primary.name, model: primary.model, status, configured, openSession,
    warning: parseChain(env, cap, lang, feature).warning,
    preferred(language: string) {
      const { primary: p } = availability(cap, chain(language), language);
      return { name: p.name, model: p.model };
    },
    async *stream(input: Parameters<TtsProvider["stream"]>[0]) {
      const session = openSession();
      try { yield* session.stream(input); } finally { session.close(); }
    },
  };
}

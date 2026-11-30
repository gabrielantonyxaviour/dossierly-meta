import type { EnvLike } from "../../model/roles";
import { parseChain, type Capability, type SpeechProviderName } from "./chain";
import { transcribeChain } from "./clip-chain";
import { elevenStt, elevenTts } from "./elevenlabs";
import { geminiStt, geminiTts } from "./gemini";
import { chainLive } from "./live-chain";
import { openaiStt, openaiTts } from "./openai";
import { providerStatus, skipReason } from "./routing";
import { sarvamStt, sarvamTts } from "./sarvam";
import { ttsChainSession } from "./tts-chain";
import type { SpeechClip, SttProvider, TtsProvider, FetchLike } from "./types";

const sttFactories = { openai: openaiStt, gemini: geminiStt, elevenlabs: elevenStt, sarvam: sarvamStt };
const ttsFactories = { openai: openaiTts, gemini: geminiTts, elevenlabs: elevenTts, sarvam: sarvamTts };

function candidates<T>(env: EnvLike, cap: Capability, factories: Record<SpeechProviderName, (e: EnvLike) => T>) {
  const { names, warning } = parseChain(env, cap);
  const providers = names.map(name => {
    const scoped = Object.assign(Object.create(env ?? null), { ["VOICE_" + cap.toUpperCase() + "_CHAIN"]: name });
    return factories[name](scoped);
  });
  return { providers, warning };
}

function availability<T extends SttProvider | TtsProvider>(providers: T[]) {
  const status = providers.map(providerStatus);
  const preferred = providers.find((_, i) => status[i].ok);
  return { configured: !!preferred, primary: preferred ?? providers[0], status };
}

export function getSttProvider(env: EnvLike) {
  const { providers, warning } = candidates(env, "stt", sttFactories);
  const { configured, primary, status } = availability(providers);
  return {
    name: primary.name, model: primary.model, batchModel: primary.batchModel, status, configured, warning,
    transcribe: (clip: SpeechClip, f?: FetchLike) => transcribeChain(env, providers, clip, f),
    live: (...args: Parameters<SttProvider["live"]>) => chainLive(env, providers, ...args),
  };
}

export function getTtsProvider(env: EnvLike) {
  const { providers, warning } = candidates(env, "tts", ttsFactories);
  const { configured, primary, status } = availability(providers);
  const openSession = () => ttsChainSession(env, providers);
  return {
    name: primary.name, model: primary.model, status, configured, warning, openSession,
    preferred(lang: string) {
      const p = providers.find(provider => !skipReason("tts", provider, [lang])) ?? primary;
      return { name: p.name, model: p.model };
    },
    async *stream(input: Parameters<TtsProvider["stream"]>[0]) {
      const session = openSession();
      try { yield* session.stream(input); } finally { session.close(); }
    },
  };
}

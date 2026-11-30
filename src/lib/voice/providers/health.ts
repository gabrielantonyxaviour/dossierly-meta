import {
  CAPS, parseChain, resolveChain, SPEECH_PROVIDERS, validateVars, voiceVars, type Capability, type Feature,
} from "./chain";
import { hydrate, languageCooldowns } from "./cooldown";
import { capabilityProviders } from "./index";
import { voiceConfig } from "./override";
import { VOICE_LANGS } from "../protocol";
import { providerStatus, skipReason } from "./selection";

export function voiceAvailability(env: object, textOnly: string[]) {
  const { chains } = validateVars(voiceVars(env));
  const languages = [...VOICE_LANGS, "pl", "ja", "zh"].filter(lang => !textOnly.includes(lang));
  const available = (cap: Capability, feature: Feature) => {
    const providers = capabilityProviders(env, cap);
    return languages.some(lang => resolveChain(chains, cap, lang, feature)
      .some(name => !skipReason(cap, providers[name], [lang])));
  };
  return {
    asr: { online: available("stt", "DICTATION") || available("stt_stream", "CALL") },
    tts: { online: available("tts", "READ") || available("tts_stream", "CALL") },
  };
}

export async function voiceHealth(bindings: object) {
  const { env, invalidKeys, override_invalid } = await voiceConfig(bindings);
  const vars = voiceVars(env);
  const { invalid } = validateVars(vars);
  const capabilities = Object.fromEntries(await Promise.all(CAPS.map(async cap => {
    const prefix = "VOICE_" + cap.toUpperCase() + "_CHAIN";
    const adapters = capabilityProviders(env, cap);
    const providers = await Promise.all(SPEECH_PROVIDERS.map(async name => {
      await hydrate(env, name, cap);
      return { ...providerStatus(adapters[name], cap), languages: languageCooldowns(name, cap) };
    }));
    const overrides: Record<string, string[]> = {};
    for (const key of Object.keys(vars)) {
      if (!key.startsWith(prefix + "_")) continue;
      const suffix = key.slice(prefix.length + 1);
      const match = /^(?:(CALL|DICTATION|READ)(?:_|$))?([A-Z]{2})?$/.exec(suffix);
      if (match) overrides[suffix] = parseChain(env, cap, match[2] ?? "auto", match[1] as Feature).names;
    }
    return [cap, { chain: parseChain(env, cap).names, overrides, providers }];
  })));
  return { capabilities, config_invalid: [...new Set([...invalid, ...invalidKeys])], override_invalid };
}

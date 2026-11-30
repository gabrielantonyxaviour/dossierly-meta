import { CAPS, parseChain, SPEECH_PROVIDERS, validateVars, voiceVars, type Feature } from "./chain";
import { hydrate, languageCooldowns } from "./cooldown";
import { capabilityProviders } from "./index";
import { voiceConfig } from "./override";
import { providerStatus } from "./selection";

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

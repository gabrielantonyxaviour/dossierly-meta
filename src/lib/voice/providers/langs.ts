import { VOICE_LANGS } from "../protocol";
import type { Capability, SpeechProviderName } from "./chain";

const appLanguages = new Set<string>([...VOICE_LANGS, "pl", "ja", "zh"]);
const indicTts = new Set("bn en gu hi kn ml mr or pa ta te".split(" "));
const indicStt = new Set([...indicTts, ..."as brx doi kok ks mai mni ne sa sat sd ur".split(" ")]);

const languageSets = {
  openai: { stt: appLanguages, tts: appLanguages },
  gemini: {
    stt: new Set([...appLanguages].filter(lang => lang !== "ta")),
    tts: new Set([...appLanguages].filter(lang => lang !== "uk")),
  },
  elevenlabs: { stt: appLanguages, tts: appLanguages },
  sarvam: { stt: indicStt, tts: indicTts },
};

export function baseLanguage(lang: string) {
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "auto") return base;
  if (!/^[a-z]{2,3}$/.test(base)) return "und";
  return base === "od" ? "or" : base;
}

export function supportsLanguage(name: SpeechProviderName, lang: string, cap: Capability) {
  const kind = cap.startsWith("stt") ? "stt" : "tts";
  return (!lang || lang === "auto") ? kind === "stt" : languageSets[name][kind].has(baseLanguage(lang));
}

export function spokenLanguage(lang: string, text: string) {
  if (lang && lang !== "auto") return baseLanguage(lang);
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  return /[\u0900-\u097F]/.test(text) ? "hi" : "en";
}

export function sarvamLanguage(lang: string, live = false) {
  if (lang === "auto") return lang;
  const code = baseLanguage(lang);
  return (code === "or" && !live ? "od" : code) + "-IN";
}

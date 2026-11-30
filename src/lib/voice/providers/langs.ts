import { VOICE_LANGS } from "../protocol";
import type { SpeechProviderName } from "./types";

const appLanguages = new Set<string>([...VOICE_LANGS, "pl", "ja", "zh"]);
const indicTts = new Set("bn en gu hi kn ml mr or pa ta te".split(" "));
const indicStt = new Set([...indicTts, ..."as brx doi kok ks mai mni ne sa sat sd ur".split(" ")]);

const languageSets = {
  openai: { stt: appLanguages, tts: appLanguages },
  // In addition to Google's published lists, the 2026-11-30 bake-off measured Tamil clip/live STT
  // and independently transcribed Gemini's generated Ukrainian audio against the reference sentence.
  gemini: { stt: appLanguages, tts: appLanguages },
  elevenlabs: { stt: appLanguages, tts: appLanguages },
  sarvam: { stt: indicStt, tts: indicTts },
};

function baseLanguage(lang: string) {
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return base === "od" ? "or" : base;
}

export function supportsLanguage(name: SpeechProviderName, lang: string, cap: "stt" | "tts") {
  return !lang || languageSets[name][cap].has(baseLanguage(lang));
}

export function sarvamLanguage(lang: string, live = false) {
  const code = baseLanguage(lang);
  return (code === "or" && !live ? "od" : code) + "-IN";
}

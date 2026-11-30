import { VOICE_LANGS } from "../protocol";

// Only send language hints offered by a Dossierly voice or upload entry point.
const languages = new Set<string>([...VOICE_LANGS, "pl", "ja", "zh"]);

export function transcriptionHints(bias: string[], terms: string[]) {
  return {
    prompt: "A conversation about Polish public offices, appointments and residence documents.",
    languages: [...new Set(bias.filter(lang => languages.has(lang)))],
    keywords: [...new Set(terms.map(s => s.trim()).filter(s => s && s.length <= 100 && !/[<>\r\n]/.test(s)))],
  };
}

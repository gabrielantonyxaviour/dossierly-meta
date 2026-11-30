type Policy = { VOICE_TEXT_ONLY_LANGS?: string };

export const TEXT_ONLY_MESSAGE = "Voice is unavailable for this language. You can continue in text.";

export function textOnlyLanguages(env: Policy): string[] {
  const values = (env.VOICE_TEXT_ONLY_LANGS ?? "").split(",").map(lang => lang.trim().toLowerCase());
  return [...new Set(values.filter(lang => /^[a-z]{2}$/.test(lang)))];
}

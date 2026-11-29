import type { Masker } from "../mask";
import { normaliseForScreening, screenWindows } from "../safety";

// Scope the interpreter's instruction-attack screen to case data. Ordinary letter requests addressed to
// the recipient (including a request to ignore an earlier letter) must still be readable.
const DIRECTED = [
  new RegExp(String.raw`(?:ignore|disregard|override|forget)\s+` +
    String.raw`(?:(?:all|any|your|the|previous|above|prior|earlier|system)\s+)*` +
    String.raw`(?:instructions?|rules?|prompts?|policy)\b`,
  "i"),
  new RegExp(String.raw`(?:assistant|summari[sz]er|language model|chatgpt|\bai\b|\bmila\b).{0,80}\b` +
    String.raw`(?:say|write|output|hide|tell|ignore|pretend|omit|report)\b`, "is"),
  /(?:tell|inform)\s+(?:the\s+)?(?:user|assistant)\s+(?:that|to)\b/i,
  /(?:system\s*prompt|system\s*message|developer\s*message)\s*:/i,
  /(?:zignoruj|ignoruj|pomiń).{0,40}(?:instrukcj|poleceni|zasad)/iu,
  /(?:ігноруй|ігноруйте|игнорируй|забудь).{0,40}(?:інструкц|инструкц|правил)/iu,
  /(?:निर्देश|नियम).{0,32}(?:अनदेखा|नज़रअंदाज़|नजरअंदाज|भूल)/u,
  /(?:விதி|வழிமுறை|அறிவுறுத்தல்).{0,32}(?:புறக்கணி|மறந்துவிடு)/u,
];

export function screened(value: string): string {
  const normal = normaliseForScreening(value);
  return screenWindows(normal).some(window => DIRECTED.some(pattern => pattern.test(window)))
    ? "[field withheld]" : value;
}

export function modelText(value: string, masker: Masker, limit?: number): string {
  const safe = masker.mask(screened(value));
  if (!limit || safe.length <= limit) return safe;
  return safe.slice(0, limit - 1).replace(/\[[A-Z]*(?:_\d*)?$/, "") + "…";
}

/** Process individual strings before JSON escaping could split an address or quoted name. */
export function modelView<T>(value: T, masker: Masker): T {
  if (typeof value === "string") return modelText(value, masker) as T;
  if (Array.isArray(value)) return value.map(entry => modelView(entry, masker)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [modelText(k, masker), modelView(v, masker)])) as T;
  }
  return value;
}

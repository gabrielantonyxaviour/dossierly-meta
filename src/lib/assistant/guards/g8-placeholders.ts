import { drop, keep, type Guard } from "./types";

const types = "NAME|PESEL|ADDRESS|EMAIL|IBAN|CASE|PHONE|PASSPORT|DOB|CARD";
const id = `(?:${types})[_-]\\p{Nd}+`;
export const PLACEHOLDER = new RegExp(
  `\\[\\s*(?:[A-Z]{2,14}[_\\s-]*\\p{Nd}+|d\\d+)\\s*\\]|(?<![\\p{L}\\p{N}])${id}(?![\\p{L}\\p{N}])`, "iu",
);

/** Date labels can follow a supported date. Strip labels alone so the subsequent date guard still checks the value. */
export const g8Placeholders: Guard = (sentence) => {
  const text = sentence.replace(/\s*\[d\d+\]/gi, "");
  return !text.trim() || PLACEHOLDER.test(text) ? drop() : keep(text);
};

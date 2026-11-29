import { drop, keep, type Guard } from "./types";

/** A placeholder such as [NAME_1] or [PESEL_2], with the spacing the masker itself tolerates. */
export const PLACEHOLDER = /\[\s*[A-Z]{2,10}[_\s-]*\d+\s*\]/;

/**
 * G8 other people and placeholders: only this turn's own masker is restored (before the guards run), so a
 * placeholder still in a sentence is unknown or belongs to nobody here. The sentence goes.
 */
export const g8Placeholders: Guard = (sentence) => (PLACEHOLDER.test(sentence) ? drop() : keep(sentence));

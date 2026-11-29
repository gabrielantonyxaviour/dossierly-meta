import { detectIdentifiers } from "../../mask/patterns";
import { drop, keep, type Guard } from "./types";

// Contact destinations belong in a server-built source link. Letter text and model prose cannot authorize one.
const URL = /(?:https?:\/\/|www\.|mailto:|tel:)|\b[a-z\d-]+\.(?:pl|com|org|net|gov|eu|example)(?:\b|\/)/i;
const phone = (s: string) => /(?:\+|00)\d[\d\s().-]{6,}\d/u.test(s)
  || detectIdentifiers(s).some(hit => hit.type === "PHONE" || hit.type === "EMAIL");

export const gContact: Guard = sentence => URL.test(sentence) || phone(sentence) ? drop() : keep(sentence);

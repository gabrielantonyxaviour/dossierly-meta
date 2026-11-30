import { matchesAny } from "../../assistant/guards/phrases";

// The model can put SAY ahead of SHOW. Only a server-generated confirmation follows a delivered card.
export function screenClaim(sentence: string) {
  return matchesAny(sentence, "screen") || matchesAny(sentence, "pointing") || matchesAny(sentence, "pointerOnly")
    || /\bon (?:your |the )?screen\b|на (?:вашем )?экране|na (?:twoim )?ekranie/iu.test(sentence);
}

export const screenConfirmation: Partial<Record<string, string>> = {
  en: "It's on your screen now.", uk: "Тепер це на вашому екрані.", ru: "Теперь это на вашем экране.",
  hi: "अब यह आपकी स्क्रीन पर है।", ta: "இப்போது உங்கள் திரையில் உள்ளது.", pl: "Teraz widać to na ekranie.",
};

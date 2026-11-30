import { matchesAny } from "../../assistant/guards/phrases";

// The model can put SAY ahead of SHOW. Only a server-generated confirmation follows a delivered card.
const display = [
  /\bon (?:your |the )?screen\b|\bon[- ]screen now\b|на (?:вашем )?экране|na (?:twoim )?ekranie/iu,
  /\b(?:I |we )(?:can(?:not|'t)|could(?:n't| not)) (?:point|highlight|show)\b/iu,
  /en (?:tu|su|la) pantalla|trên màn hình|sa (?:iyong )?screen|ekranınızda|على (?:شاشتك|الشاشة)/iu,
  /স্ক্রিনে|পর্দায়|స్క్రీన్[‌ ]?(?:పై|లో)|తెరపై|स्क्रीनवर|पडद्यावर|ಪರದೆಯ ಮೇಲೆ|ಸ್ಕ್ರೀನ್ ಮೇಲೆ/u,
];

export function screenClaim(sentence: string) {
  return matchesAny(sentence, "screen") || matchesAny(sentence, "pointing") || matchesAny(sentence, "pointerOnly")
    || display.some(pattern => pattern.test(sentence));
}

export const screenConfirmation: Partial<Record<string, string>> = {
  en: "It's on your screen now.", uk: "Тепер це на вашому екрані.", ru: "Теперь это на вашем экране.",
  hi: "अब यह आपकी स्क्रीन पर है।", ta: "இப்போது உங்கள் திரையில் உள்ளது.", pl: "Teraz widać to na ekranie.",
};

import { B, E, re } from "./types";

// Correspondence uses "należy", "powinien Pan złożyć" and "przysługuje odwołanie" for factual obligations.
export const pl = {
  advice: [
    re(`${B}(?<!nie )(radzę|doradzam|polecam|zalecam|sugeruję)${E}`),
    re(`${B}(na (pana|pani) miejscu|moim zdaniem|najlepiej będzie|(pana|pani|twoje) szanse)${E}`),
    re(`${B}(na pewno )?zostanie (rozpatrzon[ay] pozytywnie|odrzucon[ay]|zaakceptowan[ay])${E}`),
  ],
  ask: [
    re(`${B}czy (powinnam|powinienem|warto) (się odwołać|złożyć odwołanie|podpisać)${E}`),
    re(`${B}jakie (są moje|mam) szanse${E}`),
  ],
  claims: [
    re(`${B}(?<!nie )(wysłał[ae]m|przesłał[ae]m|złożył[ae]m|opłacił[ae]m|zapłacił[ae]m|` +
      `zadzwonił[ae]m|zalogował[ae]m się)${E}`),
    re(`${B}(odpowiedź|opłata|odwołanie) (został[ao] )?(wysłan[ae]|opłacon[ae]|złożon[ae])${E}`),
  ],
  savedClaims: [re(`${B}(?<!nie )(zapisał[ae]m|dodał[ae]m|oznaczył[ae]m)${E}`)],
};

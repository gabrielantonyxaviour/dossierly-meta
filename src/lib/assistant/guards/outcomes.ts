import { B, E, re } from "./phrases/types";

const HI_DECIDED = "(हो (गया|गई|चुका|चुकी)|कर (दिया गया|दी गई|लिया गया|ली गई))";
const EN_DECIDED = "(?:has been|have been|was|were|got|is|are) (?:already )?";
const approved = [
  re(`${B}${EN_DECIDED}(approved|granted|accepted)${E}`),
  re(`${B}(मंज़ूर|मंजूर|स्वीकृत|स्वीकार) ${HI_DECIDED}`),
  re("मंज़?ूरी मिल गई"),
  re(`${B}(схвалено|схвалили|задоволено|одобрено|одобрили)${E}`),
  re("அங்கீகரிக்கப்பட்ட(து|ுள்ளது)|ஏற்கப்பட்டது|அனுமதி கிடைத்துவிட்டது"),
  re(`${B}(wniosek (został )?(zaakceptowany|zatwierdzony)|przyznano (panu |pani )?zezwolenie)${E}`),
];
const refused = [
  re(`${B}${EN_DECIDED}(refused|rejected|denied|dismissed)${E}`),
  re(`(अस्वीकार|अस्वीकृत|नामंज़ूर|नामंजूर|खारिज|ख़ारिज|रद्द) ${HI_DECIDED}`),
  re(`${B}(відхилено|відхилили|відмовлено|відмовили|отказали|отказано|отклонили|отклонено)${E}`),
  re("நிராகரிக்கப்பட்ட(து|ுள்ளது)|மறுக்கப்பட்டது"),
  re(`${B}(wniosek (został )?odrzucony|odmówiono (panu |pani )?(wydania|zezwolenia))${E}`),
];

/** A reported decision is grounded only by the structured decision on this person's case. */
export function uncheckedOutcome(sentence: string, outcome?: "approved" | "refused"): boolean {
  const text = sentence.normalize("NFC");
  return (outcome !== "approved" && approved.some((p) => p.test(text)))
    || (outcome !== "refused" && refused.some((p) => p.test(text)));
}

/** Plain-English how-to for each way of filing a letter with a Polish tax office. Procedural only. */
export type Channel = "post" | "e_urzad" | "in_person";

export const SEND_STEPS: Record<Channel, { title: string; steps: string[]; proof: string }> = {
  e_urzad: {
    title: "Send online through e-Urząd Skarbowy (pismo ogólne)",
    steps: [
      "Log in at podatki.gov.pl with your Profil Zaufany, bank login or e-ID.",
      "Open the e-Urząd Skarbowy service and choose \"Pismo ogólne\" (general letter) to the tax office.",
      "Choose the office named in the letter and enter the case reference (znak sprawy).",
      "Paste or type a short note and attach the signed cover letter and every enclosure as files (PDF is safest).",
      "Sign the submission with Profil Zaufany or e-ID and send it.",
    ],
    proof: "Download the UPP (urzędowe poświadczenie przedłożenia) that e-Urząd Skarbowy issues after sending. " +
      "It is your proof of the date and time of filing.",
  },
  post: {
    title: "Send by registered post at Poczta Polska",
    steps: [
      "Print the Polish cover letter and every enclosure. Sign the cover letter by hand, each spouse on their own line.",
      "Put them in one envelope addressed to the office exactly as written in the letter.",
      "At a Poczta Polska post office, send it as a registered letter (list polecony), " +
        "with an optional return receipt (zwrotne potwierdzenie odbioru).",
      "Post it before the deadline ends. The posting date counts if posted at Poczta Polska " +
        "before the deadline ends; a courier does not count.",
    ],
    proof: "Keep the receipt (potwierdzenie nadania) with the posting date and tracking number. Keep a copy as well.",
  },
  in_person: {
    title: "Hand it in at the tax office",
    steps: [
      "Print two copies of the Polish cover letter and one set of the enclosures. Sign both cover letters by hand.",
      "Go to the office's document-intake desk (kancelaria / punkt obsługi) during opening hours, before the deadline ends.",
      "Hand over the set and ask them to stamp the date on your second copy of the cover letter.",
    ],
    proof: "Ask for a stamped copy (potwierdzenie złożenia) showing the date of filing, and keep it.",
  },
};

// Sources read 2026-11-30. Art. 142 ust. 1 points 1–3 and ust. 3:
// https://isap.sejm.gov.pl/isap.nsf/download.xsp/WDU20250001079/U/D20251079Lj.pdf
// Registration: https://www.katowice.uw.gov.pl/usluga/cudzoziemcy/prowadzenie-dzialalnosci-gospodarczej
// Wielkopolski UW documents: https://migrant.poznan.uw.gov.pl/en/procedury/business-activity
// UNVERIFIED as a universal attachment: a printed registry extract. Ask the applicant to check the entry.
export const BUSINESS_DOCUMENTS = {
  businessInsurance: [
    "Health insurance in Poland",
    "Use your ZUS coverage certificate or a private policy covering treatment in Poland.",
  ],
  businessRegistration: [
    "Business registration and role",
    "Check your CEIDG entry as a sole trader, or the KRS entry and documents showing your role in the company. " +
      "Include professional authorisation if your occupation requires it.",
  ],
  businessIncome: [
    "Regular personal income",
    "Use tax or income records showing a stable income that covers you and your dependants.",
  ],
  businessEvidence: [
    "Evidence for one Article 142 business condition",
    "Use tax records showing last tax year’s business income reached 12 times the previous year’s " +
      "average gross monthly wage in the business’s region, " +
      "or contracts and ZUS records for two eligible employees on permanent full-time contracts " +
      "for the year before filing. If neither applies yet, show how you will meet one condition " +
      "with a business plan backed by funds, contracts or investments.",
  ],
  businessAnnex: [
    "Check whether your company must sign Annex 1",
    "If applying as an owner serving on the board, a managing general partner or a commercial proxy under " +
      "Article 142(3), have the company complete Annex 1 in MOS. Sole traders skip this step.",
  ],
} as const;

// Classify the object requested. "Przedłożenie kopii" is a document request, whereas
// "podpisanie umowy" asks for a signature, even though it mentions a document.
const ACTION = [
  /^(?:osobist\w* )?(?:stawiennictw|stawien|stawic|stawiac|podpisani|podpisac|uzupeln|(?:pisemn\w* )?wyjasn|udzieleni\w* wyjasn)/,
  /^(?:(?:zloz|zklad|przedloz|udziel|przesl|nadesl)\w* (?:pisemn\w* )?)wyjasn/,
  /^(?:explain|clarify|attend|appear|sign|complete|pay|correct|amend)\b/,
  /^(?:(?:submit|provide|send|give) (?:an? |written )*)?(?:explanations?|clarification)\b/,
];
const DOCUMENT = [
  /\b(?:zaswiadczen|umow|odpis|wyciag|kopi|deklarac|tlumaczen|zeznan|paszport|dokument|dowod|potwierdzen)\w*/,
  /\b(?:akt(?:u|em|y|ow)?|pit|upo)\b/,
  /\b(?:certificates?|agreements?|copies|copy|statements?|extracts?|returns?|declarations?|translations?|deeds?)\b/,
  /\b(?:documents?|proof|receipts?|passports?|leases?|insurance|photos?|invoices?|records?|forms?)\b/,
];

export function isDocumentRequest(ask: string) {
  const text = ask.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ł", "l")
    .replace(/^\s*(?:\d+[.)]|[-•])?\s*/, "").trim();
  return !ACTION.some((pattern) => pattern.test(text)) && DOCUMENT.some((pattern) => pattern.test(text));
}

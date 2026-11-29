/** Keep legal abbreviations together, while a year ending in "р." or "r." may end a sentence. */
const dot = "․";
const abbreviations = [
  "art", "ust", "pkt", "poz", "nr", "ul", "tel", "dz", "tj", "tzw", "np", "itd", "etc", "wg", "zł",
  "mr", "mrs", "dr", "st", "ст", "гр", "вул", "ред", "см", "напр", "груд", "jan", "feb", "mar", "apr",
  "jun", "jul", "aug", "sept?", "oct", "nov", "dec",
];
const abbreviation = new RegExp(`(?<![\\p{L}])(?:${abbreviations.join("|")})\\.(?=\\s)`, "giu");
const boundary = /(?<=[.!?…।॥][)"'”’\]]*)\s+/u;

export function splitSentences(paragraph: string): string[] {
  const safe = paragraph
    .replace(/\bDz\.\s*U\./gi, (m) => m.replaceAll(".", dot))
    .replace(abbreviation, (m) => m.replace(".", dot))
    .replace(/(\d{4})\s+([rр])\.(?=\s+\p{Ll})/gu, (_, y, r) => `${y} ${r}${dot}`);
  return safe.split(boundary).map((s) => s.replaceAll(dot, ".").trim()).filter(Boolean);
}

export function splitReply(text: string): string[][] {
  return text.split(/\n+/).map((line) => line.trim()).filter(Boolean).map(splitSentences);
}

export function joinReply(lines: string[][]): string {
  return lines.map((s) => s.join(" ")).filter(Boolean).join("\n");
}

/*
 * Splits a reply into sentences for the guards, and joins what is left. Paragraph breaks (and bullet lines) are
 * kept. A full stop after an abbreviation ("art.", "ust.", "nr", "Dz. U.") or inside a number is not a boundary.
 */
const DOT = "․";
const ABBREVIATION = /(?<![\p{L}])(art|ust|pkt|poz|nr|no|ul|tel|dz|u|r|tj|tzw|np|itd|etc|ok|wg|zł|mr|mrs|dr|st|ст|гр|вул|ред|р|см|напр)\.(?=\s)/giu;
const BOUNDARY = /(?<=[.!?…।॥][)"'”’\]]*)\s+/u;

export function splitSentences(paragraph: string): string[] {
  const safe = paragraph.replace(ABBREVIATION, (m) => m.replace(".", DOT));
  return safe.split(BOUNDARY).map((s) => s.replaceAll(DOT, ".").trim()).filter(Boolean);
}

/** One entry per non-empty line; each line is its sentences. */
export function splitReply(text: string): string[][] {
  return text.split(/\n+/).map((line) => line.trim()).filter(Boolean).map(splitSentences);
}

export function joinReply(lines: string[][]): string {
  return lines.map((s) => s.join(" ")).filter(Boolean).join("\n");
}

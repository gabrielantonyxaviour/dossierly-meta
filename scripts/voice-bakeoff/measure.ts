export function wordErrors(reference: string, transcript: string, lang: string) {
  const segmenter = new Intl.Segmenter(lang, { granularity: "word" });
  const words = (text: string) => {
    const normalized = text.normalize("NFC").toLocaleLowerCase(lang).replace(/[’ʼ]/gu, "'");
    return Array.from(segmenter.segment(normalized)).filter(s => s.isWordLike).map(s => s.segment);
  };
  const source = words(reference);
  const heard = words(transcript);
  if (!source.length) throw new Error("A sample line must contain words.");
  let previous = Array.from({ length: heard.length + 1 }, (_, i) => i);
  for (let i = 0; i < source.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < heard.length; j++) {
      row.push(Math.min(row[j] + 1, previous[j + 1] + 1, previous[j] + Number(source[i] !== heard[j])));
    }
    previous = row;
  }
  return { errors: previous[heard.length], words: source.length };
}

export function csvRow(cells: (number | string)[]) {
  return cells.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",") + "\n";
}

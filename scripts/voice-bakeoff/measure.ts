/** Read MPEG Layer III frame durations. Handles variable bitrate and the different MPEG sample rates. */
export function mp3Seconds(bytes: Buffer): number {
  let pos = 0;
  if (bytes.toString("ascii", 0, 3) === "ID3") {
    const size = bytes.subarray(6, 10);
    if (size.length !== 4 || size.some(b => b > 127)) throw new Error("Invalid MP3 ID3 header.");
    pos = 10 + size.reduce((total, n) => total * 128 + n, 0);
    if (bytes[3] === 4 && (bytes[5] & 16)) pos += 10;
  }
  let seconds = 0;
  while (pos < bytes.length) {
    if (bytes.length - pos === 128 && bytes.toString("ascii", pos, pos + 3) === "TAG") break;
    if (pos + 4 > bytes.length || bytes[pos] !== 255 || (bytes[pos + 1] & 230) !== 226) {
      throw new Error("Expected an MP3 audio frame.");
    }
    const version = (bytes[pos + 1] >> 3) & 3;
    const bitrates = version === 3
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const bitrate = bitrates[bytes[pos + 2] >> 4];
    const rate = [44100, 48000, 32000][(bytes[pos + 2] >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    if (version === 1 || !bitrate || !rate) throw new Error("Unsupported MP3 frame header.");
    const samples = version === 3 ? 1152 : 576;
    const frameBytes = Math.floor(samples * bitrate * 1000 / (8 * rate)) + ((bytes[pos + 2] >> 1) & 1);
    pos += frameBytes;
    if (pos > bytes.length) throw new Error("Incomplete MP3 audio frame.");
    seconds += samples / rate;
  }
  if (!seconds) throw new Error("The speech service returned an empty clip.");
  return seconds;
}

export function wordErrorRate(reference: string, transcript: string, lang: string): number {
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
  return previous[heard.length] / source.length;
}

export function csvRow(cells: (number | string)[]) {
  return cells.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",") + "\n";
}

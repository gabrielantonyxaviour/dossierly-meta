// Comparison keys only. Restoration always uses the original spelling that appeared in the text.
const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", ё: "yo", є: "ye", ж: "zh", з: "z",
  и: "y", і: "i", ї: "yi", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "",
  ъ: "", ы: "y", э: "e", ю: "yu", я: "ya",
};
const DEVANAGARI: Record<string, string> = {
  अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ai", ओ: "o", औ: "au",
  क: "k", ख: "kh", ग: "g", घ: "gh", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v",
  श: "sh", ष: "sh", स: "s", ह: "h", "्": "", "ा": "a", "ि": "i", "ी": "i",
  "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ं": "n", "ँ": "n",
};
const LETTER = { ...CYRILLIC, ...DEVANAGARI, ł: "l", w: "v" };
const words = (s: string) => s.matchAll(/[\p{L}\p{M}]+/gu);
const key = (s: string) => Array.from(s.toLowerCase().normalize("NFC"), ch =>
  (LETTER as Record<string, string>)[ch] ?? ch,
).join("").normalize("NFD").replace(/\p{M}/gu, "");

export class NameVariants {
  private forms = new Set<string>();

  include(names: string[]) {
    for (const n of names) for (const [word] of words(n)) {
      const base = key(word);
      if (base.length < 3) continue;
      this.forms.add(base);
      if (base.length < 4 || !base.endsWith("a")) continue;
      const stem = base.slice(0, -1);
      for (const suffix of ["y", "i", "e", "u", "ie", "oi", "oyu", "ej", "iej", "a"]) {
        this.forms.add(stem + suffix);
      }
    }
  }

  spans(text: string) {
    if (!this.forms.size) return [];
    return Array.from(words(text)).flatMap(m => this.forms.has(key(m[0]))
      ? [{ type: "NAME" as const, start: m.index!, end: m.index! + m[0].length }]
      : []);
  }
}

import type { CaseSnapshot } from "../case/types";
import { fixedLine } from "./fixed-lines";
import type { Ledger } from "./ledger";
import type { ResolvedPage } from "./page-context";
import type { TurnInput } from "./schema";

const timing = [
  /\b(?:when|what date|which (?:date|day)|by (?:what|which)|how (?:long|many days)|deadline|due date)\b/iu,
  /(?:कब|किस (?:तारी[खख़]+|दिन)|कितने दिन|आखिरी तारीख|अंतिम तिथि|समय[- ]?सीमा)/u,
  /(?:коли|до якого (?:дня|числа)|до якої дати|термін|строк|скільки днів)/iu,
  /(?:எப்போது|எப்போதுக்குள்|எந்தத்? தேதிக்குள்|காலக்கெடு|கடைசி தேதி|எத்தனை நாட்கள்)/u,
  /(?:когда|до какого числа|срок ответа|do kiedy|termin odpowiedzi)/iu,
  /\bdue\b/iu,
];
const deadlineWords = [
  /\b(?:deadlines?|due|by when|how long (?:do|have) I)\b/iu,
  /(?:कब तक|समय[- ]?सीमा|अंतिम तिथि|आखिरी तारीख)/u,
  /(?:до якого дня|термін|строк|срок ответа|до какого числа|do kiedy|termin odpowiedzi)/iu,
  /(?:எப்போதுக்குள்|தேதிக்குள்|காலக்கெடு|கடைசி தேதி)/u,
];
const replyWords = /(?:\b(?:reply|respond|answer|response|submit)\b|जवाब|відпові|பதில்|ответ|odpowi)/iu;
const nonReply = /(?:appointment|interview|permit expir|rent|payment|fee|decision due)/iu;

/** The stored relation selects the date. A question about one letter can never pick an unrelated deadline. */
export function letterDeadline(
  input: TurnInput,
  page: ResolvedPage | null,
  snapshot: CaseSnapshot,
  ledger: Ledger,
  lastLetterId?: string,
): { text: string; deadlineId: string } | null {
  if (!timing.some((re) => re.test(input.text))) return null;
  if (nonReply.test(input.text) || /\b(?:how (?:was|is).*counted|which law|what happens if)\b/iu.test(input.text)) {
    return null;
  }
  if (!replyWords.test(input.text) && !deadlineWords.some((re) => re.test(input.text))) return null;
  if (input.page_context?.entity && !page?.entity) return null;
  const letters = snapshot.documents.filter(
    (d) => d.kind === "letter" && !d.extractedFields.draft && !d.extractedFields.triggeredBy,
  );
  const named = letters.filter((d) =>
    [d.id, d.title, d.extractedFields.caseNumber].some(
      (key) => key && input.text.toLowerCase().includes(key.toLowerCase()),
    ),
  );

  const read = [...new Set(ledger.letters.map((l) => l.documentId))];
  const currentDeadline =
    page?.entity?.kind === "deadline" ? snapshot.deadlines.find((d) => d.id === page.entity?.id) : undefined;
  const origin = page?.entity?.kind === "document" ? page.entity.id : currentDeadline?.triggeredBy;
  if (named.length > 1 && !named.some((d) => d.id === origin)) return null;
  const mentioned = /letter|summons|पत्र|лист|கடித|письм|pism/iu.test(input.text) || replyWords.test(input.text);
  if (!origin && !read.length && !named.length && !mentioned && !lastLetterId) return null;
  const letterId =
    (named.length === 1 ? named[0]?.id : undefined) ??
    origin ??
    (read.length === 1 ? read[0] : undefined) ??
    lastLetterId ?? (letters.length === 1 ? letters[0]?.id : undefined);
  if (!letterId || !letters.some((d) => d.id === letterId)) return null;
  const matches = snapshot.deadlines.filter((d) => d.triggeredBy === letterId);
  const selected =
    currentDeadline?.triggeredBy === letterId
      ? currentDeadline
      : matches.sort(
          (a, b) => Number(b.status === "open") - Number(a.status === "open") || a.dueDate.localeCompare(b.dueDate),
        )[0];
  if (!selected) return null;
  const tag = ledger.addDate(selected.dueDate, { kind: "deadline", id: selected.id });
  return { text: `${fixedLine("assistant.page.deadline", input.locale)}: {{date:${tag}}}.`, deadlineId: selected.id };
}

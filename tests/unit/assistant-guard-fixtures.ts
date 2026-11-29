import type { Locale } from "@/lib/i18n/locales";
import { runGuards } from "@/lib/assistant/guards";
import { resolverFor } from "@/lib/assistant/fixed-lines";
import { Ledger } from "@/lib/assistant/ledger";

/** A ledger that holds the summons deadline (14 Dec 2026), the letter's date (10 Nov), 340 zł and art. 57. */
function ledger() {
  const l = new Ledger("2026-11-30");
  l.addDate("2026-12-14", { kind: "deadline", id: "ddl_sum" });
  l.addDate("2026-11-10", { kind: "document", id: "doc_sum" });
  l.addDate("2027-02-01", { kind: "profile" });
  l.addDate("2026-08-01", { kind: "event" });
  l.amounts.add(34000);
  l.addArticleNumbers("KPA art. 57 §1");
  return l;
}

export function run(
  text: string, locale: Locale = "en",
  over: { blocks?: number; saved?: boolean; outcome?: "approved" | "refused" } = {},
) {
  const l = ledger();
  if (over.saved) l.savedRefs.add("ref_1");
  return runGuards(text, {
    locale, ledger: l, resolve: resolverFor(locale), blockCount: over.blocks ?? 0,
    protectedTerms: ["Arjun", "Raman"], decisionOutcome: over.outcome,
  });
}

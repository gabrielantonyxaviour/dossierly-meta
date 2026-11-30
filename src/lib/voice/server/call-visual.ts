import { deadlineCard, itemsCard } from "../../assistant/blocks";
import { fixedLine } from "../../assistant/fixed-lines";
import { Ledger } from "../../assistant/ledger";
import { makeMasker } from "../../assistant/masking";
import { letterBlock, lawQuoteBlock } from "../../assistant/schema";
import { quoteArticle } from "../../assistant/tools/article";
import { getLetter } from "../../assistant/tools/letter";
import type { CaseSnapshot } from "../../case/types";
import { warsawToday } from "../../case/warsaw";
import { isLocale } from "../../i18n/locales";

export function callVisual(line: string, snapshot: CaseSnapshot, lang: string, now = new Date()) {
  const parts = line.split("|").map(s => s.trim());
  if (parts.length !== 2) return;
  const [kind, id] = parts;
  const ledger = new Ledger(warsawToday(now));
  if (kind === "deadline") {
    const block = deadlineCard(ledger, snapshot, id);
    if (block) return { block, label: block.title };
  }
  if (kind === "items" && (id === "tasks" || id === "documents")) {
    const rows = id === "tasks" ? snapshot.tasks.filter(t => t.status === "open") : snapshot.documents;
    const block = itemsCard(rows.slice(0, 5).map(r => ({ collection: id, id: r.id, title: r.title.slice(0, 200) })));
    if (block) return { block, label: fixedLine(`assistant.target.case.tab.${id}`, isLocale(lang) ? lang : "en") };
  }
  const ctx = { snapshot, now, ledger, masker: makeMasker(snapshot) };
  if (kind === "letter") {
    getLetter({ document_id: id }, ctx);
    const block = letterBlock.safeParse(ledger.letters[0]).data;
    if (block) return { block, label: snapshot.documents.find(d => d.id === id)!.title.slice(0, 200) };
  }
  if (kind === "law") {
    const match = /^(kpa|op|uoc)(\d+[a-z]?)(?:\.(\d+[a-z]?))?$/i.exec(id);
    if (!match) return;
    const act = { kpa: "KPA", op: "OP", uoc: "UoC" }[match[1].toLowerCase()];
    quoteArticle({ act, article: match[2], paragraph: match[3] }, ctx);
    const block = lawQuoteBlock.safeParse(ledger.lawBlocks[0]).data;
    if (block) return { block, label: ledger.refs[0].label };
  }
}

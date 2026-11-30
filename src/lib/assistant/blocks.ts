/*
 * Blocks, refs and follow-up chips are built by the server from the ledger, never from model text: a countdown is
 * the saved deadline with its stored rule, a law quote is the held article verbatim, a letter card is the stored
 * letter. The model only decides which things its reply is about; every block is zod-parsed before it leaves.
 */
import { findArticleRefs, findDates } from "./guards/detect";
import { SUGGEST_KEYS } from "./fixed-lines";
import type { Ledger } from "./ledger";
import {
  countdownBlock, caseItemsBlock, type CaseItemsBlock, parseBlocks, refSchema, type Block, type Ref, type Suggestion,
} from "./schema";
import type { CaseSnapshot } from "../case/types";
import { TURN } from "./limits";

export interface BuiltExtras {
  blocks: Block[];
  refs: Ref[];
  suggestions: Suggestion[];
}

export function deadlineCard(ledger: Ledger, snapshot: CaseSnapshot, id: string) {
  const dl = snapshot.deadlines.find(d => d.id === id);
  if (!dl) return;
  const { rule, legalRefUrl } = dl.computation;
  return countdownBlock.safeParse({
    type: "countdown", deadlineId: dl.id, title: dl.title, dueDate: dl.dueDate,
    daysLeft: ledger.daysLeft(dl.dueDate),
    ...(rule && legalRefUrl ? { article: { label: rule, url: legalRefUrl } } : {}),
  }).data;
}

export function itemsCard(items: CaseItemsBlock["items"]) {
  return caseItemsBlock.safeParse({ type: "case_items", items: items.slice(0, 5) }).data;
}

export function buildExtras(
  ledger: Ledger,
  snapshot: CaseSnapshot,
  reply: { text: string; dateIds: Set<string> },
  toolsUsed: Set<string>,
  firstDeadlineId?: string,
): BuiltExtras {
  const named = new Set(reply.dateIds);
  for (const h of findDates(reply.text)) {
    const d = h.iso ? ledger.trusted(h.iso) : ledger.byMonthDay(h.md);
    if (firstDeadlineId && snapshot.deadlines.some((dl) => dl.id === firstDeadlineId && dl.dueDate === d?.iso))
      continue;
    if (d) named.add(d.id);
  }
  const preview = ledger.previews.at(-1);
  const blocks: unknown[] = preview ? [preview] : [];

  const shown = new Set<string>();
  const deadlineIds = new Set(firstDeadlineId ? [firstDeadlineId] : []);
  for (const id of named) {
    const source = ledger.dateById(id)?.source;
    if (source?.kind === "deadline" && source.id) deadlineIds.add(source.id);
  }
  for (const id of [...deadlineIds].slice(0, 3)) {
    const card = deadlineCard(ledger, snapshot, id);
    if (!card) continue;
    shown.add(card.deadlineId);
    blocks.push(card);
  }

  const written = new Set(findArticleRefs(reply.text));
  const laws = ledger.lawBlocks.filter((b) => written.has(b.article.toLowerCase())).slice(0, 2);
  blocks.push(...laws);

  const letter = ledger.letters.at(-1);
  if (letter) blocks.push(letter);

  const shownDocs = new Set(letter ? [letter.documentId] : []);
  const items = ledger.touched
    .filter((t) => !(t.collection === "deadlines" && shown.has(t.id)) && !shownDocs.has(t.id))
    .slice(0, 5);
  if (items.length) blocks.push(itemsCard(items));

  const refs = [
    ...laws.map((b) =>
      ledger.refs.find((r) => r.kind === "law" && r.url === b.sourceUrl && r.label.includes(`art. ${b.article}`)),
    ),
    ...ledger.touched
      .slice(0, 5)
      .map((t): Ref => ({ kind: "case_item", label: t.title, collection: t.collection, id: t.id })),
  ].flatMap((r) => {
    const p = refSchema.safeParse(r);
    return p.success ? [p.data] : [];
  });

  const suggestions: Suggestion[] = [];
  if (preview) suggestions.push({ key: "assistant.suggest.save_on_letter", action: {
    type: "walkthrough", id: "count_deadline", document_id: preview.documentId,
  } });
  if (letter && !shown.size) suggestions.push({ key: SUGGEST_KEYS.deadlineForLetter });
  if (shown.size && !laws.length) suggestions.push({ key: SUGGEST_KEYS.lawForDeadline });
  if (toolsUsed.has("residence_status") && !shown.size) suggestions.push({ key: SUGGEST_KEYS.whatsNext });

  return { blocks: parseBlocks(blocks), refs, suggestions: suggestions.slice(0, TURN.maxSuggestions) };
}

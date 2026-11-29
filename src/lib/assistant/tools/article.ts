import { z } from "zod";
import { ARTICLES, articleLabel, type ArticleId } from "../../legal/articles";
import { TAX_ARTICLES, TAX_SOURCE_URL } from "../../legal/tax/articles";
import type { Ledger, QuotedArticle } from "../ledger";
import { fit } from "./fit";
import { toolError, type ReadToolCtx, type ToolOutcome } from "./types";

export const articleArgs = z.object({
  act: z.enum(["KPA", "UoC", "OP"]),
  article: z.string().min(1).max(10),
  paragraph: z.string().max(6).optional(),
});
const EXAMPLE = { act: "KPA", article: "57", paragraph: "1" };

const norm = (s: string) => s.trim().toLowerCase().replace(/^art\.?\s*/, "").replace(/^[§]\s*/, "");

/** Every article and paragraph held, as "KPA 57", "UoC 108", "OP 12" lines, for a refusal. */
export function heldArticles(): string[] {
  const kpa = Object.values(ARTICLES).map((a) => `${a.act} ${a.article}`);
  const op = [...new Set(Object.keys(TAX_ARTICLES).map((k) => `OP ${k.split(".")[0]}`))];
  return [...kpa, ...op];
}

/** The token id the model writes inside {{law:...}}: "kpa57.1", "uoc108", "op12.1". */
export const lawId = (act: "KPA" | "UoC" | "OP", article: string, paragraph?: string): string =>
  `${act.toLowerCase()}${article}${paragraph ? `.${paragraph}` : ""}`;

function record(ledger: Ledger, q: QuotedArticle, text: string, url: string) {
  ledger.quoted.set(q.id, q);
  ledger.articleNumbers.add(q.article.toLowerCase());
  if (!ledger.lawBlocks.some((b) => b.act === q.act && b.article === q.article && b.paragraph === q.paragraph)) {
    ledger.lawBlocks.push({
      type: "law_quote", act: q.act, article: q.article, ...(q.paragraph ? { paragraph: q.paragraph } : {}),
      text, sourceUrl: url,
    });
    ledger.refs.push({ kind: "law", label: q.label, url });
  }
}

/** Verbatim Polish text and source of a held article. Refusals list the available articles. */
export function quoteArticle(raw: unknown, ctx: ReadToolCtx): ToolOutcome {
  const parsed = articleArgs.safeParse(raw);
  const stage = "stage.quoting" as const;
  if (!parsed.success) {
    return { content: toolError("Pass act (KPA, UoC or OP), article and optionally paragraph.", EXAMPLE), stage: null };
  }
  const { act } = parsed.data;
  const article = norm(parsed.data.article);
  const paragraph = parsed.data.paragraph ? norm(parsed.data.paragraph) : undefined;
  const refuse = () => ({
    content: toolError(`That article is not held. Held articles: ${heldArticles().join(", ")}.`, EXAMPLE), stage,
  });
  if (act === "OP") {
    const keys = Object.keys(TAX_ARTICLES).filter(k => k.split(".")[0] === article
      && (!paragraph || k.split(".")[1] === paragraph));
    if (!keys.length) return refuse();
    const only = paragraph ?? (keys.length === 1 ? keys[0]!.split(".")[1] : undefined);
    const q: QuotedArticle = { id: lawId("OP", article, only), act, article, ...(only ? { paragraph: only } : {}),
      label: `Ordynacja podatkowa art. ${article}${only ? ` §${only}` : ""}` };
    const text = keys.map((k) => `§${k.split(".")[1]}. ${TAX_ARTICLES[k]!.textPl}`).join(" ");
    record(ctx.ledger, q, text, TAX_SOURCE_URL);
    const note = ctx.ledger.addEngineText(TAX_ARTICLES[keys[0]!]!.sourceNote);
    return {
      content: fit({ act, article, paragraph, textPl: text, source: TAX_SOURCE_URL, note, token: `{{law:${q.id}}}` }),
      stage,
    };
  }
  const entries = Object.entries(ARTICLES) as Array<[ArticleId, (typeof ARTICLES)[ArticleId]]>;
  const hit = entries.find(([, a]) => a.act === act && a.article.toLowerCase() === article);
  if (!hit) return refuse();
  const [id, a] = hit;
  const text = paragraph ? a.paragraphs[paragraph] : a.textPl;
  if (!text) {
    const held = Object.keys(a.paragraphs).join(", ");
    return { content: toolError(`Article ${a.article} has no paragraph ${paragraph}. Held paragraphs: ${held}.`,
      EXAMPLE), stage };
  }
  const q: QuotedArticle = {
    id: lawId(act, a.article, paragraph), act, article: a.article,
    ...(paragraph ? { paragraph } : {}), label: articleLabel(id, paragraph),
  };
  record(ctx.ledger, q, text, a.sourceUrl);
  return { content: fit({
    act, article: a.article, paragraph, title: a.title, textPl: text, source: a.sourceUrl,
    note: ctx.ledger.addEngineText(a.sourceNote), token: `{{law:${q.id}}}`,
  }), stage };
}

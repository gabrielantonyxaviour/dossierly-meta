/*
 * The assistant's tools and their one dispatch. S1 reads only: nothing here writes to the case. Every tool is
 * validated, reads from this turn's snapshot, and returns text with dates tagged for the ledger and names masked.
 * An error returns a message the model can act on, with a valid example of the call.
 */
import type { ToolSpec } from "../../model/anthropic-tools";
import { normaliseHints } from "../guide/hints";
import { refuse } from "../guide/refusal";
import { appGuide, pointAt, navigateTo, startWalkthrough } from "./guide";
import { countDeadline } from "./count";
import { guideSpecs } from "./guide-specs";
import { getCaseItem } from "./item";
import { getLetter } from "./letter";
import { quoteArticle } from "./article";
import { residenceStatus } from "./residence";
import { toolError, type ReadToolCtx, type ToolCtx, type ToolOutcome } from "./types";

export type { ToolCtx, ToolOutcome } from "./types";

const fn = (name: string, description: string, parameters: Record<string, unknown>): ToolSpec => ({
  type: "function", function: { name, description, parameters },
});
export const TOOL_NAMES = ["get_case_item", "get_letter", "quote_article", "residence_status",
  "app_guide", "point_at", "navigate", "start_walkthrough", "count_deadline"] as const;

export const READ_TOOL_DEFS: ToolSpec[] = [
  fn("get_case_item", "Read one item of this case in full: a document, deadline, task, event or appointment, " +
    "by collection and id from the case summary.", {
    type: "object",
    properties: {
      collection: { type: "string", enum: ["documents", "deadlines", "tasks", "events", "appointments"] },
      id: { type: "string" },
    },
    required: ["collection", "id"],
  }),
  fn("get_letter", "Read one incoming letter: who wrote it, its date and reference, what it asks, " +
    "its stored deadline rule and the deadline already counted for it.", {
    type: "object", properties: { document_id: { type: "string" } }, required: ["document_id"],
  }),
  fn("quote_article", "The verbatim Polish text of a held article (KPA, UoC or OP = Ordynacja podatkowa), " +
    "with its source link. Use it for every law you mention.", {
    type: "object",
    properties: {
      act: { type: "string", enum: ["KPA", "UoC", "OP"] }, article: { type: "string" }, paragraph: { type: "string" },
    },
    required: ["act", "article"],
  }),
  fn("residence_status", "Where this residence case stands: stage, checklist counts, filing date, legal stay, " +
    "next appointment and next step.", { type: "object", properties: {} }),
];

export const TOOL_DEFS = [...guideSpecs, ...READ_TOOL_DEFS];
const readNames = READ_TOOL_DEFS.map(tool => tool.function.name);

/** Runs one tool call and returns what the model sees. Never throws; unknown names and bad JSON come back as errors. */
export function assistTool(name: string, rawArgs: string, ctx: ReadToolCtx | ToolCtx): ToolOutcome {
  let args: unknown;
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return "guide" in ctx ? refuse("schema", "Pass valid JSON.", {})
      : { content: toolError("The arguments were not valid JSON."), stage: null };
  }
  try {
    if ("guide" in ctx) {
      const normalized = normaliseHints(name, args);
      switch (name) {
        case "app_guide": return appGuide(normalized, ctx);
        case "point_at": return pointAt(normalized, ctx);
        case "navigate": return navigateTo(normalized, ctx);
        case "start_walkthrough": return startWalkthrough(normalized, ctx);
        case "count_deadline": return countDeadline(normalized, ctx);
      }
    }
    switch (name) {
      case "get_case_item": return getCaseItem(args, ctx);
      case "get_letter": return getLetter(args, ctx);
      case "quote_article": return quoteArticle(args, ctx);
      case "residence_status": return residenceStatus(ctx);
      default: {
        const names = "guide" in ctx ? TOOL_NAMES : readNames;
        return { content: toolError(`Unknown tool. Use one of: ${names.join(", ")}.`), stage: null };
      }
    }
  } catch {
    return { content: toolError("That tool failed. Try again with different arguments."), stage: null };
  }
}

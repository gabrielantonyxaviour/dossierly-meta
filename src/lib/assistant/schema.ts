/*
 * The assistant's wire contract. One zod schema validates blocks on both sides (the server before it saves or
 * sends, the UI before it renders); an unknown block is dropped, never rendered.
 */
import { z } from "zod";
import { ENTITY_KINDS, NAV_PAGES, NAV_ROUTE, PAGE_IDS, pageForPath } from "./registry/pages";
import { LOCALES } from "@/lib/i18n/locales";
import { TARGET_IDS } from "./registry/targets";
import { LIVE_WALKTHROUGH_IDS, walkthroughById } from "./registry/walkthroughs";
import { CHAT, TURN } from "./limits";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const short = (max: number) => z.string().max(max);

export const countdownBlock = z
  .object({
    type: z.literal("countdown"),
    deadlineId: id,
    title: short(200),
    dueDate: isoDate,
    daysLeft: z.number().int(),
    article: z.object({ label: short(120), url: z.string().url().max(400) }).optional(),
  })
  .strict();

export const lawQuoteBlock = z
  .object({
    type: z.literal("law_quote"),
    act: z.enum(["KPA", "UoC", "OP"]),
    article: short(10),
    paragraph: short(10).optional(),
    text: short(6000),
    sourceUrl: z.string().url().max(400),
  })
  .strict();

export const caseItemsBlock = z
  .object({
    type: z.literal("case_items"),
    items: z
      .array(
        z
          .object({
            collection: z.enum(["documents", "deadlines", "tasks", "events", "appointments"]),
            id,
            title: short(200),
            date: isoDate.optional(),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();

export const letterBlock = z
  .object({
    type: z.literal("letter"),
    documentId: id,
    from: short(200).optional(),
    dated: isoDate.optional(),
    reference: short(120).optional(),
  })
  .strict();

const walk = z.enum(LIVE_WALKTHROUGH_IDS);
export const previewBlock = z.object({
  type: z.literal("deadline_preview"), documentId: id, dueDate: isoDate, startDate: isoDate,
  rule: short(400), steps: z.array(short(400)).max(8), article: countdownBlock.shape.article, saved: z.literal(false),
}).strict();
const walked = z.object({
  type: z.literal("walkthrough_done"), walkthroughId: walk, steps: z.number().int().min(1).max(12),
  deadlineId: id.optional(),
}).strict();
export const callBlock = z.object({
  type: z.literal("call"),
  sessionId: id,
  startedAt: z.iso.datetime(),
  durationSec: z.number().int().nonnegative(),
  lines: z.array(z.object({ who: z.enum(["user", "agent"]), text: short(500) }).strict()).max(40),
  shown: z.array(z.object({
    kind: z.enum(["countdown", "law_quote", "letter", "case_items"]), label: short(200),
  }).strict()).max(40),
  actions: z.array(z.object({ kind: z.enum(["task", "deadline", "reminder"]), title: short(200) }).strict()).max(40),
}).strict();
export type CallBlock = z.infer<typeof callBlock>;

export const blockSchema = z.discriminatedUnion("type", [
  countdownBlock, lawQuoteBlock, caseItemsBlock, letterBlock, previewBlock, walked, callBlock,
]);
export type Block = z.infer<typeof blockSchema>;
export type CountdownBlock = z.infer<typeof countdownBlock>;
export type LawQuoteBlock = z.infer<typeof lawQuoteBlock>;
export type CaseItemsBlock = z.infer<typeof caseItemsBlock>;
export type LetterBlock = z.infer<typeof letterBlock>;

/** Keeps the blocks this version knows and drops the rest (an older client reading a newer reply, or a bad block). */
export function parseBlocks(value: unknown): Block[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((b) => {
    const r = blockSchema.safeParse(b);
    return r.success ? [r.data] : [];
  });
}

/** Where an answer came from: a law article or a case item. Shown as the sources row. */
export const refSchema = z
  .object({
    kind: z.enum(["law", "case_item"]),
    label: short(200),
    url: z.string().url().max(400).optional(),
    collection: z.enum(["documents", "deadlines", "tasks", "events", "appointments"]).optional(),
    id: id.optional(),
  })
  .strict();
export type Ref = z.infer<typeof refSchema>;

/** A follow-up the person may tap. `key` is a message key the client resolves, never model text. */
export const ROUTE_CHOICES = ["tell", "fill", "show"] as const;
export type RouteChoice = typeof ROUTE_CHOICES[number];
const choice = z.object({ walkthrough: walk, route: z.enum(ROUTE_CHOICES) }).strict();
const start = z.object({ type: z.literal("walkthrough"), id: walk, document_id: id.optional() }).strict();
const nav = z.object({ type: z.literal("navigate"), page: z.enum(NAV_PAGES),
  route: short(200).regex(NAV_ROUTE) }).strict();
export const uiActionSchema = z.discriminatedUnion("type", [
  nav, z.object({ type: z.literal("point"), target: z.enum(TARGET_IDS) }).strict(), start,
]).refine(a => a.type !== "navigate" || pageForPath(a.route) === a.page, "Unexpected destination");
export type UiAction = z.infer<typeof uiActionSchema>;
const actionOrder = { navigate: 0, point: 1, walkthrough: 2 };
export const uiActionsSchema = z.array(uiActionSchema).max(3).refine(actions =>
  actions.every((a, i) => i === 0 || actionOrder[a.type] > actionOrder[actions[i - 1]!.type]));
export const suggestionSchema = z.object({ key: short(80), action: z.discriminatedUnion("type", [
  choice.extend({ type: z.literal("route") }), start,
]).optional() }).strict();
export type Suggestion = z.infer<typeof suggestionSchema>;

export const pageIdSchema = z.enum(PAGE_IDS);
export const entitySchema = z.object({ kind: z.enum(ENTITY_KINDS), id: short(64) }).strict();

/** What a screen publishes. Ids only: no page text and no chat history ever leave the browser. */
export const pageContextSchema = z
  .object({
    page: pageIdSchema,
    entity: entitySchema.optional(),
    targets: z.array(short(80)).max(TURN.maxTargets).optional(),
    rows: z.array(short(64)).max(TURN.maxRows).optional(),
  })
  .strict();
export type PageContext = z.infer<typeof pageContextSchema>;

export const turnInputSchema = z
  .object({
    thread_id: id.optional(),
    walkthrough: z.object({ id: walk, step: short(40) }).strict()
      .refine(v => walkthroughById(v.id)?.steps.some(s => s.id === v.step)).optional(),
    route_choice: choice.optional(),
    text: z.string().trim().min(1).max(TURN.maxTextChars),
    page_context: pageContextSchema.optional(),
    origin: z.enum(["page", "sheet"]),
    mode: z.literal("chat"),
    locale: z.enum(LOCALES),
  })
  .strict();
// A stale guide client may send S2 inputs after the switch is turned off.
const ignored = z.unknown().optional().transform(() => undefined);
export const basicTurnInputSchema = turnInputSchema.extend({
  walkthrough: ignored,
  route_choice: ignored,
  page_context: pageContextSchema.extend({ targets: ignored }).optional(),
});

export type TurnInput = z.infer<typeof turnInputSchema>;

export const stageEventSchema = z.object({
  key: short(80),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type StageEvent = z.infer<typeof stageEventSchema>;

export const finalEventSchema = z.object({
  text: z.string().max(12_000),
  blocks: z.array(blockSchema).max(8).optional(),
  refs: z.array(refSchema).max(12).optional(),
  suggestions: z.array(suggestionSchema).max(TURN.maxSuggestions).optional(),
  ui_actions: uiActionsSchema.optional(),
  thread_id: short(64),
  message_ids: z.array(short(64)).max(2),
  left_today: z.number().int().min(0).optional(),
});
export type FinalEvent = z.infer<typeof finalEventSchema>;

/**
 * Terminal SSE or JSON errors. invalid means malformed input, thread_busy a concurrent write,
 * chat_full the message cap, chat_limit the per-person chat cap, and model_error a failed model turn.
 */
export const TURN_ERROR_CODES = [
  "over_budget",
  "rate_limited",
  "models_disabled",
  "daily_limit",
  "not_in_case",
  "invalid",
  "thread_busy",
  "chat_full",
  "chat_limit",
  "model_error",
] as const;
export type TurnErrorCode = (typeof TURN_ERROR_CODES)[number];

export const originPageSchema = z
  .object({
    page: pageIdSchema,
    entity: entitySchema.optional(),
    label: short(200).optional(),
  })
  .strict()
  .transform(({ page, entity, label }) => ({
    page,
    ...(entity ? { entity } : {}),
    ...(entity && entity.kind !== "stage" && entity.kind !== "event" && label ? { label } : {}),
  }));
export type OriginPage = z.infer<typeof originPageSchema>;

export const threadCreateSchema = z
  .object({
    origin: z.enum(["page", "sheet"]),
    page_context: pageContextSchema.optional(),
  })
  .strict();

export const threadPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(CHAT.maxTitleChars).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export const threadsQuerySchema = z.object({
  page: pageIdSchema.optional(),
  q: z.string().trim().max(CHAT.maxSearchChars).optional(),
  archived: z.enum(["0", "1"]).optional(),
});

export const messagesQuerySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,12}$/)
    .optional(),
});

export interface ThreadDto {
  id: string;
  title: string;
  pinned: boolean;
  origin: "page" | "sheet" | "call";
  originPage: OriginPage | null;
  updatedAt: string;
}

export interface MessageDto {
  id: string;
  role: "user" | "assistant";
  text: string;
  blocks?: Block[];
  refs?: Ref[];
  suggestions?: Suggestion[];
  ui_actions?: UiAction[];
  page?: string;
  createdAt: string;
}

/** Reopen a saved S2 chat in S1 without action chips, guide cards or empty completion notes. */
export function withoutGuide(message: MessageDto): MessageDto[] {
  const { blocks, suggestions, ui_actions, ...rest } = message;
  const cards = blocks?.filter(b => b.type !== "deadline_preview" && b.type !== "walkthrough_done");
  const chips = suggestions?.filter(s => !s.action);
  if (!message.text && !rest.refs?.length && !cards?.length && !chips?.length &&
    (blocks?.length || suggestions?.length || ui_actions?.length)) return [];
  return [{ ...rest, ...(cards?.length ? { blocks: cards } : {}), ...(chips?.length ? { suggestions: chips } : {}) }];
}

export interface HistoryMessage {
  role: "user" | "assistant";
  text: string;
  letterId?: string;
  documents?: string[];
}

export function historyMessage(message: MessageDto): HistoryMessage {
  const letter = message.blocks?.find((b) => b.type === "letter");
  const documents = message.refs?.flatMap((r) => r.collection === "documents" && r.id ? [r.id] : []);
  return { role: message.role, text: message.text,
    ...(letter ? { letterId: letter.documentId } : {}), ...(documents?.length ? { documents } : {}) };
}

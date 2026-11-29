import { parseBlocks, refSchema, suggestionSchema, uiActionsSchema, type MessageDto } from "./schema";

export interface MessageRow {
  seq: number; id: string;
  role: "user" | "assistant";
  content: string;
  page: string | null;
  created_at: number;
}

export function toMessage(r: MessageRow): MessageDto {
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(r.content) as Record<string, unknown>;
  } catch {
    /* an unreadable row shows as an empty message rather than failing the chat */
  }
  const blocks = parseBlocks(body.blocks);
  const refs = (Array.isArray(body.refs) ? body.refs : []).flatMap((x) => {
    const p = refSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
  const suggestions = (Array.isArray(body.suggestions) ? body.suggestions : []).flatMap((x) => {
    const p = suggestionSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
  const actions = uiActionsSchema.safeParse(body.ui_actions);
  return {
    id: r.id,
    role: r.role,
    text: typeof body.text === "string" ? body.text : "",
    ...(blocks.length ? { blocks } : {}),
    ...(actions.success && actions.data.length ? { ui_actions: actions.data } : {}),
    ...(refs.length ? { refs } : {}),
    ...(suggestions.length ? { suggestions } : {}),
    ...(r.page ? { page: r.page } : {}),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

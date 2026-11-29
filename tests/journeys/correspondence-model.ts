import { expect, vi } from "vitest";

export interface MessagesCall {
  model: string;
  system: string;
  messages: Array<{ role: string; content: string | Array<{ type: string; text?: string }> }>;
  tools?: Array<{ name: string }>;
}

export const jsonBlocks = (data: unknown) => [{ type: "text", text: JSON.stringify(data) }];

export function inputText(call: MessagesCall) {
  return call.messages.flatMap(({ content }) =>
    typeof content === "string" ? content : content.map((part) => part.text ?? ""),
  ).join("\n");
}

/** Exercise provider selection, masking, pricing and deserialization. Replace only the HTTP response. */
export async function withClaude<T>(
  respond: (call: MessagesCall) => unknown[], run: () => Promise<T>,
): Promise<T> {
  const outerFetch = globalThis.fetch;
  const violations: string[] = [];
  const requests = vi.fn<typeof fetch>(async (input, init) => {
    try {
      const url = input instanceof Request ? input.url : input.toString();
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      if (new Headers(init?.headers).get("x-api-key") !== "fixture") {
        throw new Error("The model request did not use the fixture Worker binding");
      }
      const call: MessagesCall = JSON.parse(String(init?.body));
      expect(call.model).toMatch(/^claude-/);
      return Response.json({
        content: respond(call), stop_reason: "end_turn", usage: { input_tokens: 360, output_tokens: 95 },
      });
    } catch (e) {
      violations.push(e instanceof Error ? e.message : "Unexpected provider call");
      return new Response(null, { status: 400 });
    }
  });
  vi.stubGlobal("fetch", requests);
  try {
    return await run();
  } finally {
    vi.stubGlobal("fetch", outerFetch);
    expect(violations).toEqual([]);
    expect(requests).toHaveBeenCalled();
  }
}

export async function streamEvents<T extends { type: string }>(res: Response): Promise<T[]> {
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/x-ndjson");
  const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line) as T);
  expect(events.filter((event) => event.type === "error")).toEqual([]);
  return events;
}

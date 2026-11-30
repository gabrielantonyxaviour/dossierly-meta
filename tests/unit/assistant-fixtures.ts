import { caseClient } from "@/lib/case/client";
import type { Env } from "@/lib/server/env";
import type { FetchLike } from "@/lib/model/net";
import type { TurnDeps } from "@/lib/assistant/turn";
import type { TurnInput } from "@/lib/assistant/schema";

export const NOW = new Date("2026-11-30T10:00:00Z");
export const NAME = "Arjun Raman";
export const PESEL = "44051401359";
export const CASE_NO = "WSC-II-S.6151.48213.2026";
export const ADDRESS = "ul. Marszałkowska 10/12 m. 5, 00-590 Warszawa";

/** A small residence case: one summons with a counted deadline, one appointment, a tax-free profile. */
export async function seedCase(env: Env, key: string) {
  const c = caseClient(key, env);
  await c.patchProfile({
    fullName: NAME,
    city: "Warszawa",
    permitType: "temporary_residence_work",
    legalStayUntil: "2027-02-01",
  });
  await c.patchFacts({ caseNumber: { value: CASE_NO, source: { type: "letter", ref: null }, confirmedByUser: true } });
  await c.create("documents", {
    id: "doc_sum", kind: "letter", source: "scan", title: "Summons to complete the application", status: "have",
    extractedFields: {
      office: "Mazowiecki Urząd Wojewódzki",
      dateOnLetter: "2026-11-10",
      caseNumber: CASE_NO,
      legalBasis: "art. 64 § 2 KPA",
      requested: "Copy of passport; proof of insurance; stamp duty 340 zł",
      summary: "The office asks for missing documents.",
      addressedTo: `${NAME}, ${ADDRESS}`, note: `PESEL ${PESEL}`, authorityFamily: "residence", letterType: "other",
    },
  });
  await c.create("deadlines", {
    id: "ddl_sum", title: "Reply to the summons", dueDate: "2026-12-14", triggeredBy: "doc_sum", status: "open",
    computation: {
      steps: ["Delivered 2026-11-16", "7 days under art. 64"],
      rule: "KPA art. 57 §1, art. 64 §2",
      legalRefUrl: "https://api.sejm.gov.pl/eli/acts/DU/2025/1691/text.pdf",
    },
  });
  await c.create("appointments", {
    id: "apt_1",
    title: "Fingerprints",
    at: "2026-12-20T09:00:00+01:00",
    location: { name: "Urząd Wojewódzki", address: "Marszałkowska 3" },
    purpose: "Fingerprints",
  });
}

export const baseInput = (over: Partial<TurnInput> = {}): TurnInput => ({
  text: "What does this letter want?", origin: "sheet", mode: "chat", locale: "en", ...over,
});

type AnthropicBody = {
  model: string;
  system?: string;
  messages: Array<{ role: string; content: unknown }>;
  tools?: unknown[];
  thinking?: unknown;
  output_config?: unknown;
};
export type Reply = {
  content: Array<Record<string, unknown>>;
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
};
export const say = (t: string): Reply => ({
  content: [{ type: "text", text: t }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1200, output_tokens: 80 },
});
export const callTools = (calls: Array<[string, unknown]>): Reply => ({
  content: calls.map(([name, input], i) => ({
    type: "tool_use",
    id: `tu_${i}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    input,
  })),
  stop_reason: "tool_use", usage: { input_tokens: 1200, output_tokens: 60 },
});

/** The date tag the model sees for an ISO date, e.g. "d3" for 2026-12-14 [d3], read from the whole request. */
export function tagOf(body: AnthropicBody, iso: string): string {
  const m = new RegExp(`${iso} \\[(d\\d+)\\]`).exec(JSON.stringify([body.system, body.messages]));
  if (!m) throw new Error(`no ledger tag for ${iso} in the request`);
  return m[1]!;
}

/** A scripted provider behind the fetch seam. Steps run in order; the last repeats. */
export function scripted(steps: Array<(body: AnthropicBody, n: number) => Reply | Promise<Reply>>) {
  const calls: AnthropicBody[] = [];
  const urls: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    urls.push(String(url));
    const body = JSON.parse(String(init?.body)) as AnthropicBody;
    calls.push(body);
    const step = steps[Math.min(calls.length - 1, steps.length - 1)]!;
    return Response.json(await step(body, calls.length));
  };
  return { fetch, calls, urls };
}

export function deps(env: Env, key: string, accountId: string, over: Partial<TurnDeps> = {}): TurnDeps {
  return { env, userId: key, accountId, plan: "one_case", guide: false, sample: false, now: () => NOW, ...over };
}

/** Additional uncounted letters for guide tests. S1 fixtures retain their single-letter resolution cases. */
export async function seedGuideLetters(env: Env, key: string) {
  const cases = caseClient(key, env);
  for (const tax of [false, true]) {
    const rule = { period: { amount: 7, unit: "days" }, from: "delivery", fixedDate: null,
      quote: "W terminie 7 dni od doręczenia.", delivery: null };
    await cases.create("documents", { id: tax ? "doc_tax" : "doc_new", kind: "letter", source: "email",
      title: tax ? "Tax office request for receipts" : "Residence office request for a photograph", status: "have",
      extractedFields: { authorityFamily: tax ? "tax" : "residence", dateOnLetter: "2026-11-09" },
      ...(tax ? { taxEvidence: { deadline: rule, asks: [], requestedDocumentIds: [] } }
        : { deadlineEvidence: rule }) });
  }
}

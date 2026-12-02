import { recordDelivery } from "./letter-delivery";
import type { LetterDelivery } from "./source-letter";
import { storedDeliverySchema } from "../legal/tax/evidence";
import { letterSnapshot } from "./letter-snapshot";
import {
  COLLECTIONS,
  type Collection,
  type CaseItemMap,
  type CaseSnapshot,
  type Facts,
  type Profile,
  businessProfileDefaults,
  defaultProfile,
  factsPatchSchema,
  factsSchema,
  itemSchemas,
  createSchemas,
  patchSchemas,
  profilePatchSchema,
  profileSchema,
} from "./types";
import { planResidenceAction, type ResidenceAction } from "../residence/actions";
import { warsawToday } from "./warsaw";

/** Minimal SQL surface (matches Durable Object `ctx.storage.sql.exec(q, ...b).toArray()`). */
export interface SqlLike {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): T[];
  transactionSync<T>(fn: () => T): T;
}

export type CaseRows = {
  items: { kind: string; id: string; json: string }[];
  singles: { key: string; json: string }[];
};

export class CaseError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

const Q = {
  items: "CREATE TABLE IF NOT EXISTS items (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id))",
  singles: "CREATE TABLE IF NOT EXISTS singles (key TEXT PRIMARY KEY, json TEXT NOT NULL)",
  getSingle: "SELECT json FROM singles WHERE key = ?",
  putSingle: "INSERT OR REPLACE INTO singles (key, json) VALUES (?, ?)",
  list: "SELECT json FROM items WHERE kind = ?",
  getItem: "SELECT json FROM items WHERE kind = ? AND id = ?",
  putItem: "INSERT OR REPLACE INTO items (kind, id, json) VALUES (?, ?, ?)",
  delItem: "DELETE FROM items WHERE kind = ? AND id = ?",
  allItems: "SELECT kind, id, json FROM items ORDER BY kind, id",
  allSingles: "SELECT key, json FROM singles ORDER BY key",
} as const;
export const CASE_QUERIES = Q;

const now = () => new Date().toISOString();
const newId = (kind: string) => `${kind.slice(0, 3)}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

function readItem<K extends Collection>(kind: K, json: string): CaseItemMap[K] {
  const item = JSON.parse(json);
  const deadline = kind === "documents" && item.taxEvidence?.deadline;
  if (deadline?.delivery?.kind === "electronic_unopened") {
    deadline.delivery = storedDeliverySchema.parse(deadline.delivery);
  }
  return item;
}

function sortItems<K extends Collection>(kind: K, rows: CaseItemMap[K][]): CaseItemMap[K][] {
  const key = (r: Record<string, unknown>): string =>
    String(kind === "deadlines" ? r.dueDate : kind === "appointments" || kind === "events" ? r.at : r.createdAt);
  const sorted = [...rows].sort((a, b) => key(a as never).localeCompare(key(b as never)));
  return kind === "events" ? sorted.reverse() : sorted; // timeline: newest first
}

export class CaseStore {
  constructor(private sql: SqlLike) {
    sql.exec(Q.items);
    sql.exec(Q.singles);
  }

  private single<T>(key: string): T | null {
    const row = this.sql.exec<{ json: string }>(Q.getSingle, key)[0];
    return row ? (JSON.parse(row.json) as T) : null;
  }

  /** Every stored row, verbatim, for a deleted-case archive (see src/lib/case-archive). */
  dump(): CaseRows {
    return {
      items: this.sql.exec<CaseRows["items"][number]>(Q.allItems).map(({ kind, id, json }) => ({ kind, id, json })),
      singles: this.sql.exec<CaseRows["singles"][number]>(Q.allSingles).map(({ key, json }) => ({ key, json })),
    };
  }

  /** Writes archived rows back into an empty case. The caller clears storage first. */
  load(rows: CaseRows): void {
    this.sql.transactionSync(() => {
      for (const r of rows.singles) this.sql.exec(Q.putSingle, r.key, r.json);
      for (const r of rows.items) this.sql.exec(Q.putItem, r.kind, r.id, r.json);
    });
  }

  retire(): void {
    this.sql.exec(Q.putSingle, "retired", "true");
  }

  isRetired(): boolean {
    return this.single<boolean>("retired") === true;
  }

  private requireWritable() {
    if (this.single<boolean>("retired")) throw new CaseError(410, "This case was removed", "person_removed");
  }

  getProfile(): Profile {
    return this.single<Profile>("profile") ?? defaultProfile();
  }

  seedProfile(seed: Pick<Profile, "fullName" | "permitType">) {
    if (!this.single<Profile>("profile")) this.patchProfile(seed);
  }

  getFacts(): Facts {
    return this.single<Facts>("facts") ?? {};
  }

  patchProfile(input: unknown): Profile {
    this.requireWritable();
    const patch = profilePatchSchema.parse(input);
    const cur = this.getProfile();
    const next = profileSchema.parse({
      ...cur, ...patch, ...businessProfileDefaults(cur, patch),
      phone: patch.phone ? { ...cur.phone, ...patch.phone } : cur.phone,
    });
    this.sql.exec(Q.putSingle, "profile", JSON.stringify(next));
    return next;
  }

  patchFacts(input: unknown): Facts {
    this.requireWritable();
    const patch = factsPatchSchema.parse(input);
    const next: Record<string, unknown> = { ...this.getFacts() };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      else if (v !== undefined) next[k] = v;
    }
    const facts = factsSchema.parse(next);
    this.sql.exec(Q.putSingle, "facts", JSON.stringify(facts));
    return facts;
  }

  list<K extends Collection>(kind: K): CaseItemMap[K][] {
    const rows = this.sql.exec<{ json: string }>(Q.list, kind).map((r) => readItem(kind, r.json));
    return sortItems(kind, rows);
  }

  get<K extends Collection>(kind: K, id: string): CaseItemMap[K] | null {
    const row = this.sql.exec<{ json: string }>(Q.getItem, kind, id)[0];
    return row ? readItem(kind, row.json) : null;
  }

  create<K extends Collection>(kind: K, input: unknown): CaseItemMap[K] {
    this.requireWritable();
    const parsed = createSchemas[kind].parse(input) as Record<string, unknown>;
    const id = (parsed.id as string | undefined) ?? newId(kind);
    if (this.get(kind, id)) throw new CaseError(409, "That item already exists", "exists");
    const at = now();
    const base: Record<string, unknown> = { ...parsed, id, createdAt: at };
    if (kind === "documents") Object.assign(base, { status: "have", fileKey: null, pages: null, extractedFields: {}, source: "user", ...parsed, id, createdAt: at });
    if (kind === "deadlines") Object.assign(base, { computation: { steps: [], rule: null, legalRefUrl: null }, triggeredBy: null, status: "open", reminders: [], ...parsed, id, createdAt: at });
    if (kind === "tasks") Object.assign(base, { detail: "", dueDeadlineId: null, origin: "user", status: "open", ...parsed, id, createdAt: at });
    if (kind === "events") Object.assign(base, { at, refs: [], ...parsed, id, createdAt: at });
    if (kind === "appointments") Object.assign(base, { location: { name: "TBD", address: "" }, purpose: "", prepTaskIds: [], ...parsed, id, createdAt: at });
    const item = itemSchemas[kind].parse(base) as CaseItemMap[K];
    this.sql.exec(Q.putItem, kind, id, JSON.stringify(item));
    return item;
  }

  patch<K extends Collection>(kind: K, id: string, input: unknown): CaseItemMap[K] {
    this.requireWritable();
    const patch = patchSchemas[kind].parse(input);
    const cur = this.get(kind, id);
    if (!cur) throw new CaseError(404, "Item not found", "not_found");
    const item = itemSchemas[kind].parse({ ...cur, ...patch, id, createdAt: (cur as { createdAt: string }).createdAt }) as CaseItemMap[K];
    this.sql.exec(Q.putItem, kind, id, JSON.stringify(item));
    return item;
  }

  remove(kind: Collection, id: string): void {
    this.requireWritable();
    if (!this.get(kind, id)) throw new CaseError(404, "Item not found", "not_found");
    this.sql.exec(Q.delItem, kind, id);
  }

  snapshot(): CaseSnapshot {
    const [documents, deadlines, tasks, events, appointments] = COLLECTIONS.map((k) => this.list(k)) as [
      CaseSnapshot["documents"], CaseSnapshot["deadlines"], CaseSnapshot["tasks"], CaseSnapshot["events"], CaseSnapshot["appointments"],
    ];
    return { profile: this.getProfile(), facts: this.getFacts(), ...letterSnapshot(documents, deadlines), tasks, events, appointments };
  }

  recordLetterDelivery(input: LetterDelivery) {
    return this.sql.transactionSync(() => recordDelivery(this, input));
  }

  /** Apply facts, progress and any appeal together, using the latest state of this one case. */
  applyResidenceAction(action: ResidenceAction): CaseSnapshot {
    return this.sql.transactionSync(() => {
      const snap = this.snapshot();
      const plan = planResidenceAction(snap, action, warsawToday());
      if (plan.facts) this.patchFacts(plan.facts);
      if (plan.profile) this.patchProfile(plan.profile);
      if (plan.deadline) {
        const { id, ...fields } = plan.deadline;
        if (this.get("deadlines", id)) this.patch("deadlines", id, fields);
        else this.create("deadlines", plan.deadline);
      }
      if (plan.removeDeadline && this.get("deadlines", plan.removeDeadline)) {
        this.remove("deadlines", plan.removeDeadline);
      }
      return this.snapshot();
    });
  }
}

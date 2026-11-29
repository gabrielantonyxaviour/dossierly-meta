# People API

All five operations require a signed account cookie. Writes require a same-origin request. Send JSON bodies with
`Content-Type: application/json`. People management always uses the signed-in account, including when the shared
sample case is open.

| Method and path | Request body | Success response |
| --- | --- | --- |
| GET `/api/people` | None | 200 `{ people: Person[] }`, holder first |
| POST `/api/people` | `{ name: string, relation: Relation, permitType?: PermitType }` | 201 `{ person: Person }` |
| PATCH `/api/people/:id` | `{ name?: string, relation?: Relation }`, at least one field | 200 `{ person: Person }` |
| DELETE `/api/people/:id` | None | 200 `{ ok: true }` |
| GET `/api/people/deadlines` | None | 200 `{ deadlines: OpenDeadline[] }`, earliest due date first |

Names are trimmed and must be 1–120 characters. Creation and edit bodies reject unknown properties.
Dates use `YYYY-MM-DD`. Timestamps are ISO 8601 strings with an offset.

```ts
type Relation = "self" | "spouse" | "child" | "parent" | "friend" | "client";
type PermitType = "temporary_residence_study" | "temporary_residence_work" | "other"
  | "temporary_residence_blue_card" | "temporary_residence_family";
type ResidenceStage = "start" | "prepare" | "file" | "waiting" | "letter" | "visit" | "decision" | "after";

type Person = {
  id: string;
  name: string;
  relation: Relation;
  permitType: PermitType | null;
  residenceStage: ResidenceStage;
  nextDeadline: { date: string; title: string } | null;
  openTasksCount: number;
  unreadLettersCount: number;
};

type OpenDeadline = {
  id: string;
  personId: string;
  name: string; // person whose deadline this is
  title: string;
  dueDate: string;
  computation: { steps: string[]; rule: string | null; legalRefUrl: string | null };
  triggeredBy: string | null;
  status: "open";
  reminders: Array<{ at: string; channel: "in_app" | "email" | "push" | "call"; sentAt: string | null }>;
  createdAt: string;
};
```

For combined lists, use `(personId, id)` as the deadline key. Different people can have the same deadline ID.
Past-due deadlines remain in the list while their status is open.

A letter counts as unread while its document is held, has no `readAt` timestamp, and has no linked
`letter_read` timeline event. Drafts from the agent are excluded. A watcher's summary and the attached copy of the
same letter count once. Mark a letter read with the existing `PATCH /api/case/documents/:id` using
`{ "readAt": "<ISO timestamp>" }`.

## Selecting a case

The holder's public ID is `me`. Omit the selector to use the holder's case in own-case mode. Case routes accept
`x-dossierly-person: <id>` or `?person=<id>`. IDs are 1–64 ASCII letters, digits, underscores or hyphens.
A header and query parameter can appear together if they agree. Duplicate query parameters and malformed selectors
return 400. An explicit selector always uses the signed-in account. A session switched to the legacy sample continues to
serve that sample on requests that omit the selector.

Client helpers live in `src/lib/client/person.ts`.

- `setActivePerson(id)` changes this tab's in-memory selection. A reload starts at `me`.
- `resetActivePerson()` clears the explicit selection after authentication or when entering the legacy sample.
- `getActivePerson()` returns the selection. `subscribePerson(listener)` returns an unsubscribe function.
- `personHeaders(init?)` adds the selector for a custom fetch. The existing client `call()` uses it automatically.
- `personUrl("/api/…")` adds the selector to image, download and EventSource URLs.

Request `GET /api/inbound/address` with the same selector to obtain the person's address on first use. The existing
holder address survives migration. The account's connected mailbox and billing remain account-level.

## Plan and error handling

The Household year covers four people total. A live household entitlement is required to add another person.
Every plan can save three household names for fee planning. A planner save creates cases only when the account has
a live Household year and room for the new members. Existing cases can be read, updated and removed after expiry.
Only the account-deletion endpoint can remove `me`. Deletions may be retried after a storage failure.

Errors use `{ error: string, code?: string }`. Expected codes include 401 `no_session`, 400 `invalid_request`,
402 `payment_required`, 403 `not_your_person`, 403 `invalid_origin`, 409 `household_full`, 409 `holder_protected` and 409 `account_deleting`.

## Existing households

The holder's Durable Object retains its original key. On first access, accounts with a live Household year import
legacy members up to the four-person limit, including the holder. The import matches IDs first and then normalized
names one-to-one. An imported billing-only name gets the editable relation `friend`. Unimported profile members
stay in the fee planner, and unimported billing records retain their original names.
An unnamed holder appears as “Account holder”. An address is allocated when requested.

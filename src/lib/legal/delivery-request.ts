import type { CommitRequest } from "../look/types";

export type TaxRoute = "hand" | "awizo" | "online";
export type TaxInbox = "e_urzad_skarbowy" | "e_doreczenia";
export interface TaxDeliveryState { route: TaxRoute; done: boolean; inbox: TaxInbox; date: string }

/** Residence letters use e-Doręczenia online and plain delivery for a collected awizo. */
export function residenceDeliveryRequest(s: TaxDeliveryState): NonNullable<CommitRequest["delivery"]> {
  if (s.route === "hand") return { kind: "delivered", date: s.date };
  if (s.route === "awizo") return s.done
    ? { kind: "delivered", date: s.date }
    : { kind: "notice", firstNoticeDate: s.date };
  return s.done ? { kind: "electronic", date: s.date }
    : { kind: "electronic_unopened", arrivalDate: s.date, channel: "e_doreczenia" };
}

export function taxDeliveryRequest(s: TaxDeliveryState): NonNullable<CommitRequest["delivery"]> {
  if (s.route === "hand") return { kind: "signed", date: s.date };
  if (s.route === "awizo") return s.done
    ? { kind: "picked_up", date: s.date }
    : { kind: "not_collected", firstNoticeDate: s.date };
  return s.done
    ? { kind: "electronic_opened", date: s.date, channel: s.inbox }
    : { kind: "electronic_unopened", arrivalDate: s.date, channel: s.inbox };
}

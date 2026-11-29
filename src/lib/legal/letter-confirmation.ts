import type { CommitRequest } from "../look/types";
import type { ComputedDeadline } from "./deadlines";
import type { TaxDelivery } from "./tax/types";

export const taxConfirmation = "Confirm the tax letter's deadline details";
export const residenceConfirmation = "Confirm the original delivery date";
export const isDeliveryConfirmation = (title: string) => title === taxConfirmation || title === residenceConfirmation;

export function receipt(delivery: CommitRequest["delivery"]): TaxDelivery | null {
  if (!delivery) return null;
  switch (delivery.kind) {
    case "delivered": return { kind: "signed", date: delivery.date };
    case "electronic": return { kind: "electronic_opened", date: delivery.date };
    case "notice": return { kind: "not_collected", firstNoticeDate: delivery.firstNoticeDate };
    default: return delivery;
  }
}

const clip = (s: string, n: number) => s.length > n ? `${s.slice(0, n - 1)}…` : s;

export function deadlineRecord(id: string, computed: ComputedDeadline) {
  const { dueDate, startDate, rule, citations } = computed;
  const steps = [...computed.steps, ...computed.warnings.map((w) => `Check: ${w}`)]
    .slice(0, 20).map((s) => clip(s, 400));
  return {
    deadline: { id, dueDate, startDate, steps, rule, citations },
    computation: { steps, rule: clip(rule, 200), legalRefUrl: citations[0]?.url ?? null },
  };
}

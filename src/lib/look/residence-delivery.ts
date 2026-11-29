import type { CommitRequest } from "./types";

export type ResidenceVia = "delivered" | "notice" | "electronic";
export type ElectronicStatus = "opened" | "unopened";

/** An inbox arrival is only a service input once the applicant confirms the letter is still unopened. */
export function residenceDelivery(
  via: ResidenceVia, status: ElectronicStatus | null, date: string,
): NonNullable<CommitRequest["delivery"]> | null {
  if (via === "notice") return { kind: "notice", firstNoticeDate: date };
  if (via === "delivered") return { kind: "delivered", date };
  if (status === "opened") return { kind: "electronic", date };
  if (status === "unopened") return { kind: "electronic_unopened", arrivalDate: date, channel: "e_doreczenia" };
  return null;
}

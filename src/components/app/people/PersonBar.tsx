"use client";
import { useCaseData } from "../shell/case-data";
import Link from "next/link";
import { resetActivePerson } from "@/lib/client/person";
import { useT } from "@/lib/i18n/client";
import { useActivePerson } from "./usePeople";
import "./people.css";

/* Shown on every screen while the app shows someone else's case, so a helper never files a letter in the wrong case. */
export function PersonBar() {
  const t = useT("people");
  const active = useActivePerson();
  const { people } = useCaseData().directory;
  if (active === "me") return null;
  const name = people?.find((p) => p.id === active)?.name ?? "";
  return (
    <div className="pp-bar" role="status">
      <span className="pp-bar-text">{name ? t("viewing", { name }) : t("viewingSomeone")}</span>
      <span className="pp-bar-actions">
        <Link href="/app/people">{t("switch")}</Link>
        <button type="button" onClick={() => resetActivePerson()}>{t("backToMine")}</button>
      </span>
    </div>
  );
}

"use client";
import { useCaseData } from "../shell/case-data";
import Link from "next/link";
import { Avatar } from "@/components/ui";
import { setActivePerson } from "@/lib/client/person";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";
import { firstNameOf, useActivePerson } from "./usePeople";
import "./people.css";

const short = (iso: string, tag: string) =>
  new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/* Home, for an account that runs several cases: one tap switches whose case the app shows. Hidden for one person. */
export function PeopleStrip() {
  const t = useT("people");
  const tag = LOCALE_TAGS[useLocale()];
  const active = useActivePerson();
  const { people } = useCaseData().directory;
  if (!people || people.length < 2) return null;
  return (
    <nav className="pp-strip" aria-label={t("stripAria")}>
      {people.map((p) => {
        const on = p.id === active;
        return (
          <button key={p.id} type="button" className={`pp-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => setActivePerson(p.id)}>
            <Avatar name={p.name} size={32} />
            <span className="pp-chip-text">
              <b>{p.id === "me" ? t("you") : firstNameOf(p.name)}</b>
              <small>{p.nextDeadline ? t("due", { date: short(p.nextDeadline.date, tag) }) : t(`stage_${p.residenceStage}`)}</small>
            </span>
          </button>
        );
      })}
      <Link href="/app/people" className="pp-chip pp-chip--all">{t("everyone")}</Link>
    </nav>
  );
}

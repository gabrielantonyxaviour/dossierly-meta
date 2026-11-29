"use client";
import { useCaseData } from "../shell/case-data";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Button, Card, EmptyState, ErrorState, Pill, Row, Section, Skeleton, TopBar } from "@/components/ui";
import { setActivePerson } from "@/lib/client/person";
import { warsawToday } from "@/lib/case/next-step";
import { useLocale, useT } from "@/lib/i18n/client";
import { LOCALE_TAGS } from "@/lib/i18n/locales";
import { AddPerson } from "./AddPerson";
import { useActivePerson, usePeopleDeadlines, type Person } from "./usePeople";
import "./people.css";

const dayDiff = (iso: string, today: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/*
 * Everyone this account runs a case for, and every open deadline across them in one list, earliest first.
 * Built for the person who handles residence and tax letters for family and friends.
 */
export function PeopleScreen() {
  const t = useT("people");
  const tag = LOCALE_TAGS[useLocale()];
  const router = useRouter();
  const active = useActivePerson();
  const { people, error, refresh } = useCaseData().directory;
  const deadlines = usePeopleDeadlines();
  const [adding, setAdding] = useState(false);
  const today = warsawToday();
  const date = (iso: string) => new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const open = (id: string) => { setActivePerson(id); router.push("/app"); };
  const when = (iso: string) => {
    const n = dayDiff(iso, today);
    return n < 0 ? <Pill tone="deadline">{t("overdue")}</Pill> : n <= 7 ? <Pill tone="deadline">{n === 0 ? t("today") : t("inDays", { n })}</Pill> : <Pill>{date(iso)}</Pill>;
  };
  const sub = (p: Person) => [p.id === "me" ? t("you") : t(`rel_${p.relation}`), p.permitType ? t(`permit_${p.permitType}`) : null, t(`stage_${p.residenceStage}`)].filter(Boolean).join(" · ");

  return (
    <div className="sh-page">
      <TopBar back={{ href: "/app", label: t("backHome") }} eyebrow={t("eyebrow")} title={t("title")}
        actions={<Button size="sm" icon="plus" onClick={() => setAdding(true)}>{t("add")}</Button>} />
      {!people && !error && <Skeleton h={220} r={22} />}
      {error && <ErrorState message={t("loadFailed")} onRetry={() => void refresh()} />}
      {people && (
        <Section title={t("peopleTitle")}>
          <Card flush>
            {people.map((p) => (
              <Row key={p.id} onClick={() => open(p.id)} chevron icon={<Avatar name={p.name} size={36} />}
                title={<>{p.name}{p.id === active && <span className="pp-here">{t("showing")}</span>}</>}
                sub={sub(p)} end={p.nextDeadline ? when(p.nextDeadline.date) : undefined} />
            ))}
          </Card>
          {people.length === 1 && <p className="ui-meta pp-hint">{t("onlyYou")}</p>}
        </Section>
      )}
      <Section title={t("allDeadlines")}>
        {!deadlines ? <Skeleton h={120} r={22} /> : deadlines.length === 0 ? (
          <EmptyState icon="clock" title={t("noDeadlines")}>{t("noDeadlinesBody")}</EmptyState>
        ) : (
          <Card flush>
            {deadlines.map((d) => (
              <Row key={`${d.personId}:${d.id}`} icon="clock" iconBg="var(--deadline-soft)" iconColor="var(--deadline)" chevron
                title={d.title} sub={`${d.name} · ${t("dueOn", { date: date(d.dueDate) })}`} end={when(d.dueDate)}
                onClick={() => { setActivePerson(d.personId); router.push(`/app/case/deadlines/${encodeURIComponent(d.id)}`); }} />
            ))}
          </Card>
        )}
      </Section>
      <p className="ui-meta">{t("privacyNote")}</p>
      <AddPerson open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void refresh(); setActivePerson(id); router.push("/app/residence/start"); }} />
    </div>
  );
}

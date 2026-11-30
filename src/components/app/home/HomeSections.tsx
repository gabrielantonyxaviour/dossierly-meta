"use client";
import Link from "next/link";
import { useTalkClick } from "../assistant/call/MilaCallProvider";
import { daysBetween, warsawDate, warsawToday } from "@/lib/case/next-step";
import type { CaseSnapshot } from "@/lib/case/types";
import { ButtonLink, Card, CheckCircle, Pill, Row, Section, useToast } from "@/components/ui";
import { Icon, type IconName } from "@/components/Icon";
import { ago, dateParts, relDays, timeLabel } from "../format";
import { eventTitle } from "../notifications/derive";
import { useCaseData } from "../shell/case-data";
import { isPhotoTask, photoCheckHref } from "../photo-link";
import { isProposal } from "../review/derive";
import { useT } from "@/lib/i18n/client";

/** title/sub are "home" message keys; the sub key is the title key + "Sub". */
const ACTIONS: { href: string; icon: IconName; key: string }[] = [
  { href: "/app/look", icon: "scan", key: "actLook" },
  { href: "/app/counter", icon: "counter", key: "actCounter" },
  { href: "/app/rehearse", icon: "mic", key: "actRehearse" },
  { href: "/app/call", icon: "phone", key: "actTalk" },
];

export function QuickActions() {
  const t = useT("home");
  const talk = useTalkClick();
  return (
    <nav className="hm-actions" aria-label={t("quickActions")}>
      {ACTIONS.map((a) => (
        <Link key={a.href} href={a.href} className="hm-action" onClick={a.href === "/app/call" ? talk : undefined}>
          <span className="hm-action-icon"><Icon name={a.icon} size={22} /></span>
          <b>{t(a.key)}</b>
          <small>{t(`${a.key}Sub`)}</small>
        </Link>
      ))}
    </nav>
  );
}

export function UpcomingAppointment({ c }: { c: CaseSnapshot }) {
  const t = useT("home");
  const today = warsawToday();
  const a = [...c.appointments].filter((x) => warsawDate(x.at) >= today).sort((x, y) => x.at.localeCompare(y.at))[0];
  if (!a) return null;
  const p = dateParts(a.at);
  const left = daysBetween(today, warsawDate(a.at));
  const prep = c.tasks.filter((t) => a.prepTaskIds.includes(t.id) && t.status === "open").length;
  return (
    <Section title={t("comingUp")} action={{ label: t("allDates"), href: "/app/case?tab=dates" }}>
      <Card className="hm-appt">
        <div className="hm-date-tile" aria-hidden="true"><small>{p.month}</small><b>{p.day}</b><small>{p.dow}</small></div>
        <div className="hm-appt-main">
          <Pill tone="official">{relDays(left)} · {timeLabel(a.at)}</Pill>
          <h3 className="ui-title">{a.title}</h3>
          <p className="ui-meta"><Icon name="pin" size={14} /> {a.location.name}{a.location.address ? `, ${a.location.address}` : ""}</p>
          {a.purpose && <p className="ui-body">{a.purpose}</p>}
          {prep > 0 && <p className="ui-meta">{prep === 1 ? t("prepOne") : t("prepMany", { n: prep })}</p>}
        </div>
      </Card>
    </Section>
  );
}

export function OpenTasks({ c }: { c: CaseSnapshot }) {
  const t = useT("home");
  const { patchItem } = useCaseData();
  const { toast } = useToast();
  const open = c.tasks.filter((t) => t.status === "open" && !isProposal(t)).slice(0, 4);
  if (!open.length) return null;
  const done = async (id: string, title: string) => {
    const ok = await patchItem("tasks", id, { status: "done" });
    toast(ok ? t("toastDone", { title }) : t("saveFailed"), { tone: ok ? "ok" : "error", action: ok ? { label: t("undo"), onClick: () => void patchItem("tasks", id, { status: "open" }) } : undefined });
  };
  const dl = new Map(c.deadlines.map((d) => [d.id, d]));
  return (
    <Section title={t("toDo")} action={{ label: t("allTasks"), href: "/app/case?tab=tasks" }}>
      <Card flush>
        {open.map((task) => {
          const d = task.dueDeadlineId ? dl.get(task.dueDeadlineId) : undefined;
          const left = d ? daysBetween(warsawToday(), d.dueDate) : null;
          return (
            <Row key={task.id} icon={<CheckCircle checked={false} label={t("markDone", { title: task.title })} onChange={() => void done(task.id, task.title)} />} title={task.title}
              sub={<>
                {d ? t("forDeadline", { title: d.title }) : task.detail || null}
                {isPhotoTask(task) && <span className="ui-row-action"><ButtonLink href={photoCheckHref(task.id)} size="sm" variant="primary" icon="camera">{t("checkPhoto")}</ButtonLink></span>}
              </>}
              end={left !== null ? <Pill tone={left <= 7 ? "deadline" : "neutral"}>{left < 0 ? t("overdue") : t("daysShort", { n: left })}</Pill> : undefined} />
          );
        })}
      </Card>
    </Section>
  );
}

const EV_ICON: Record<string, IconName> = { email_received: "mail", letter_read: "letter", call: "phone", counter_session: "counter", deadline_created: "clock", document_added: "file", note: "info" };
export const eventIcon = (t: string): IconName => EV_ICON[t] ?? "info";

export function RecentActivity({ c }: { c: CaseSnapshot }) {
  const t = useT("home");
  const tn = useT("notifications");
  const items = c.events.slice(0, 4);
  if (!items.length) return null;
  return (
    <Section title={t("recentActivity")} action={{ label: t("timeline"), href: "/app/case?tab=timeline" }}>
      <Card flush>
        {items.map((e) => (
          <Row key={e.id} icon={eventIcon(e.type)} iconBg={e.type === "call" ? "var(--agent-soft)" : undefined} iconColor={e.type === "call" ? "var(--agent-a)" : undefined}
            title={eventTitle(e.type, tn)} sub={e.summary} end={<span className="ui-num">{ago(e.at)}</span>} href={`/app/case?tab=timeline#${e.id}`} />
        ))}
      </Card>
    </Section>
  );
}

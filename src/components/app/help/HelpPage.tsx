"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, Row, Section, TopBar } from "@/components/ui";
import { Icon, type IconName } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { SUPPORT_EMAIL } from "@/lib/support";
import "@/components/ui/shell.css";
import "./help.css";

/* What each part of Dossierly does, with a link to where it lives, plus the guard, the FAQ and the legal links. */
const STEPS: { icon: IconName; key: string; href: string }[] = [
  { icon: "prepare", key: "prepare", href: "/app/residence/prepare" },
  { icon: "counter", key: "meet", href: "/app/counter" },
  { icon: "calendar", key: "wrap", href: "/app/residence/visit" },
  { icon: "letter", key: "letters", href: "/app/case/documents" },
];

const FAQ = ["1", "2", "3", "4"];

export function HelpPage() {
  const t = useT("help");
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="sh-page hp">
      <TopBar title={t("title")} back={{ href: "/app", label: t("backHome") }} sub={t("lead")} />

      <Section title={t("kicker")}>
        <Card flush>
          {STEPS.map((s) => <Row key={s.key} icon={s.icon} title={t(`${s.key}Title`)} sub={t(`${s.key}Body`)} href={s.href} chevron />)}
        </Card>
      </Section>

      <Section title={t("agentKicker")}>
        <Card flush>
          <Row icon="sparkle" title={t("agentTitle")} sub={t("agentBody")} href="/legal/privacy" chevron />
          <Row icon="shield" title={t("guardTitle")} sub={`${t("guardBody")} ${t("guardLawyer")}`} />
          <Row icon="chat" title={t("personTitle")} sub={t("personBody")} href="/app/help/person" chevron />
        </Card>
      </Section>

      <Section title={t("faqTitle")}>
        <Card flush className="hp-faq">
          {FAQ.map((n) => {
            const isOpen = open === n;
            return (
              <div key={n} className="hp-q">
                <button type="button" className="hp-q-btn" aria-expanded={isOpen} aria-controls={`hp-a${n}`} onClick={() => setOpen(isOpen ? null : n)}>
                  <span>{t(`q${n}`)}</span>
                  <Icon name="chevron" size={16} />
                </button>
                <div id={`hp-a${n}`} className="hp-a" hidden={!isOpen}><p>{t(`a${n}`)}</p></div>
              </div>
            );
          })}
        </Card>
      </Section>

      <p className="ui-meta hp-foot">
        <Link href="/limits">{t("limits")}</Link>
        <span aria-hidden="true">·</span>
        <Link href="/legal/terms">{t("terms")}</Link>
        <span aria-hidden="true">·</span>
        <Link href="/legal/privacy">{t("privacyNotice")}</Link>
        <span aria-hidden="true">·</span>
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </p>
    </div>
  );
}

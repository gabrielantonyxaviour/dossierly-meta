"use client";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { dayLabel } from "../format";
import type { Block } from "./api";

/* Facts Mila shows are built by the server from the case and the deadline engines, never typed by the model. */
const COLLECTION_HREF: Record<string, (id: string) => string> = {
  documents: (id) => `/app/case/documents/${encodeURIComponent(id)}`,
  deadlines: (id) => `/app/case/deadlines/${encodeURIComponent(id)}`,
  tasks: () => "/app/case?tab=tasks",
  appointments: () => "/app/case?tab=dates",
};

function Countdown({ b }: { b: Extract<Block, { type: "countdown" }> }) {
  const t = useT("assistant");
  const tone = b.daysLeft < 0 ? "past" : b.daysLeft <= 7 ? "near" : "far";
  return (
    <Link href={`/app/case/deadlines/${encodeURIComponent(b.deadlineId)}`} className={`as-block as-count as-count--${tone}`}>
      <span className="as-count-n ui-num">{Math.abs(b.daysLeft)}</span>
      <span className="as-count-body">
        <small>{b.daysLeft < 0 ? t("daysAgo") : b.daysLeft === 0 ? t("dueToday") : t("daysLeft")}</small>
        <b>{b.title}</b>
        <span>{dayLabel(b.dueDate, { year: true })}{b.article ? ` · ${b.article.label}` : ""}</span>
      </span>
      <Icon name="chevron" size={18} />
    </Link>
  );
}

function LawQuote({ b }: { b: Extract<Block, { type: "law_quote" }> }) {
  const t = useT("assistant");
  return (
    <figure className="as-block as-law">
      <figcaption><span className="ui-num">{b.act} art. {b.article}{b.paragraph ? ` § ${b.paragraph}` : ""}</span>
        <a href={b.sourceUrl} target="_blank" rel="noreferrer">{t("source")}<Icon name="external" size={13} /></a>
      </figcaption>
      <blockquote lang="pl">{b.text}</blockquote>
    </figure>
  );
}

function CaseItems({ b }: { b: Extract<Block, { type: "case_items" }> }) {
  return (
    <ul className="as-block as-items">
      {b.items.map((i) => (
        <li key={`${i.collection}:${i.id}`}>
          <Link href={(COLLECTION_HREF[i.collection] ?? (() => "/app/case"))(i.id)}>
            <span>{i.title}</span>{i.date && <small className="ui-num">{dayLabel(i.date)}</small>}
            <Icon name="chevron" size={16} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Letter({ b }: { b: Extract<Block, { type: "letter" }> }) {
  return (
    <Link href={`/app/case/documents/${encodeURIComponent(b.documentId)}`} className="as-block as-letter">
      <Icon name="letter" size={18} />
      <span><b>{b.from ?? "—"}</b><small>{[b.dated && dayLabel(b.dated), b.reference].filter(Boolean).join(" · ")}</small></span>
      <Icon name="chevron" size={16} />
    </Link>
  );
}

export function Blocks({ blocks }: { blocks?: Block[] }) {
  if (!blocks?.length) return null;
  return (
    <div className="as-blocks">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "countdown": return <Countdown key={i} b={b} />;
          case "law_quote": return <LawQuote key={i} b={b} />;
          case "case_items": return <CaseItems key={i} b={b} />;
          case "letter": return <Letter key={i} b={b} />;
          default: return null;
        }
      })}
    </div>
  );
}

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

/** A deadline Mila counted from the person's answers. Nothing is saved: only the app's Count button saves. */
function Preview({ b }: { b: Extract<Block, { type: "deadline_preview" }> }) {
  const t = useT("assistant");
  return (
    <div className="as-block as-preview">
      <div className="as-preview-head">
        <span className="as-preview-tag">{t("block.preview_title")}</span>
        <small>{t("block.preview_from", { date: dayLabel(b.startDate, { year: true }) })}</small>
      </div>
      <b className="as-preview-due">{dayLabel(b.dueDate, { year: true })}</b>
      <span className="as-preview-rule">{b.article
        ? <a href={b.article.url} target="_blank" rel="noreferrer">{b.rule}<Icon name="external" size={12} /></a>
        : b.rule}</span>
      {b.steps.length > 0 && <ol className="as-preview-steps">{b.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
      <p className="as-preview-note">{t("line.preview_not_saved")}</p>
    </div>
  );
}

/** The chat's record of a finished walkthrough. */
function Walked({ b }: { b: Extract<Block, { type: "walkthrough_done" }> }) {
  const t = useT("assistant");
  const title = t(`wt.${b.walkthroughId}.title`);
  const body = <><Icon name="check" size={16} /><span>{t("guide.walked", { title, n: String(b.steps) })}</span></>;
  return b.deadlineId
    ? <Link href={`/app/case/deadlines/${encodeURIComponent(b.deadlineId)}`} className="as-block as-walked">{body}<Icon name="chevron" size={16} /></Link>
    : <div className="as-block as-walked">{body}</div>;
}

const dur = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const ACTION_ICON = { task: "task", deadline: "calendar", reminder: "bell" } as const;

/** The saved record of a voice call: duration, what Mila showed and did, the transcript behind a toggle. */
function CallCard({ b }: { b: Extract<Block, { type: "call" }> }) {
  const t = useT("assistant");
  return (
    <div className="as-block as-call">
      <div className="as-call-head"><Icon name="phone" size={15} /><b>{t("callCardTitle")}</b><small className="ui-num">{dur(b.durationSec)}</small></div>
      {(b.shown.length > 0 || b.actions.length > 0) && (
        <ul>
          {b.shown.map((x, i) => <li key={`s${i}`}><Icon name="look" size={13} /> {t("callCardShowed", { label: x.label })}</li>)}
          {b.actions.map((x, i) => <li key={`a${i}`}><Icon name={ACTION_ICON[x.kind]} size={13} /> {x.title}</li>)}
        </ul>
      )}
      {b.lines.length > 0 && (
        <details>
          <summary>{t("callCardTranscript")}</summary>
          <ol>{b.lines.map((l, i) => <li key={i}><b>{l.who === "agent" ? t("name") : t("callYou")}</b>{l.text}</li>)}</ol>
        </details>
      )}
    </div>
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
          case "deadline_preview": return <Preview key={i} b={b} />;
          case "walkthrough_done": return <Walked key={i} b={b} />;
          case "call": return <CallCard key={i} b={b} />;
          default: return null;
        }
      })}
    </div>
  );
}

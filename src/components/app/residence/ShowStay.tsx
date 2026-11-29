"use client";
import { Button, ButtonLink, EmptyState, ErrorState, Skeleton, TopBar } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { stayProof } from "@/lib/residence/stay-proof";
import { useCaseData } from "../shell/case-data";
import { filedOn } from "./path";
import "@/components/residence/residence.css";
import "./residence-app.css";

/*
 * "Show this": a Polish page the person hands over on their phone or on paper when someone (HR, a landlord, a bank)
 * sees an expired card. The Polish part is fixed text from stay-proof.ts; the line above it, in the person's own
 * language, says what the page is and what it is not.
 */
export function ShowStay() {
  const t = useT("residence");
  const { status, snapshot, error, refresh } = useCaseData();
  if (status === "loading" && !snapshot) {
    return <div className="sh-page rs-page" aria-busy="true"><div style={{ height: 56 }} /><Skeleton h={36} w="70%" /><Skeleton h={320} r={22} /></div>;
  }
  if (!snapshot) return <div className="sh-page rs-page"><ErrorState message={error ?? t("loadFailed")} onRetry={() => void refresh()} /></div>;
  const proof = stayProof(snapshot, filedOn(snapshot));
  return (
    <div className="sh-page rs-page">
      <TopBar back={{ href: "/app/residence/waiting", label: t("stage_waiting") }} eyebrow={t("stayEyebrow")} title={t("stayTitle")} />
      {!proof ? (
        <EmptyState icon="case" title={t("stayNotFiled")} action={<ButtonLink href="/app/residence/file" size="sm">{t("addFiling")}</ButtonLink>}>
          {t("stayNotFiledBody")}
        </EmptyState>
      ) : (
        <div className="rp-screen rs-screen">
          <p className="rp-note">{t("stayLead")}</p>
          <article className="rs-stay" lang="pl">
            <h2>{proof.heading}</h2>
            <p>{proof.lead}</p>
            <dl>
              {proof.rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}
            </dl>
            <figure>
              <figcaption>{proof.lawLabel}</figcaption>
              <blockquote>{proof.lawQuote}</blockquote>
              <a href={proof.lawUrl} target="_blank" rel="noreferrer">isap.sejm.gov.pl</a>
            </figure>
            <p>{proof.proofLine}</p>
            <p>{proof.workLine}</p>
            <p className="rs-stay-note">{proof.notOfficial}</p>
          </article>
          <div className="rs-stay-actions">
            <Button variant="secondary" onClick={() => window.print()}>{t("stayPrint")}</Button>
          </div>
          <p className="rp-note">{t("stayNotOfficial")}</p>
        </div>
      )}
    </div>
  );
}

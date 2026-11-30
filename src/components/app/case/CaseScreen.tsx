"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorState, IconLink, Segmented, Skeleton, TopBar } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { permitLabel } from "../format";
import { currentStage } from "@/lib/residence/stage";
import { useCaseData } from "../shell/case-data";
import { CaseHeader } from "./CaseHeader";
import { KeyCards } from "./KeyCards";
import { ReviewEntry } from "../review/ReviewEntry";
import { DatesTab, DocumentsTab, TasksTab } from "./CaseTabs";
import { TimelineTab } from "./TimelineTab";
import "./case.css";
import { assist } from "../assistant/guide/assist";

const TABS = ["timeline", "dates", "documents", "tasks"] as const;
type Tab = (typeof TABS)[number];

export function CaseScreen() {
  const t = useT("case");
  const tr = useT("residence");
  const { status, snapshot, error, refresh } = useCaseData();
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "timeline";
  const setTab = (t: Tab) => router.replace(`/app/case?tab=${t}`, { scroll: false });
  if (status === "loading") return <div className="sh-page"><div style={{ height: 56 }} /><Skeleton h={40} w="50%" /><Skeleton h={160} r={22} /><Skeleton h={300} r={22} /></div>;
  if (!snapshot) return <div className="sh-page"><ErrorState message={error ?? t("loadFailed")} onRetry={() => void refresh()} /></div>;
  const c = snapshot;
  const openTasks = c.tasks.filter((t) => t.status === "open").length;
  const openDates = c.deadlines.filter((d) => d.status === "open").length + c.appointments.length;
  return (
    <div className="sh-page cs">
      <TopBar
        title={t("title")}
        eyebrow={permitLabel(c.profile.permitType)}
        sub={tr(`stage_${currentStage(c)}`)}
        actions={<IconLink href={`/app/chat?q=${encodeURIComponent(t("askCaseQ"))}`} icon="sparkle" label={t("askAboutCase")} />}
      />
      <CaseHeader c={c} />
      <KeyCards c={c} />
      <ReviewEntry c={c} always />
      <div className="cs-tabs">
        <Segmented label={t("sections")} value={tab} onChange={setTab} options={[
          { value: "timeline", label: t("tab_timeline"), attrs: assist("case.tab.timeline") },
          { value: "dates", label: t("tab_dates"), count: openDates, attrs: assist("case.tab.dates") },
          { value: "documents", label: t("tab_documents"), count: c.documents.length, attrs: assist("case.tab.documents") },
          { value: "tasks", label: t("tab_tasks"), count: openTasks, attrs: assist("case.tab.tasks") },
        ]} />
      </div>
      <div role="tabpanel" aria-label={t(`tab_${tab}`)}>
        {tab === "timeline" && <TimelineTab c={c} />}
        {tab === "dates" && <DatesTab c={c} />}
        {tab === "documents" && <DocumentsTab c={c} />}
        {tab === "tasks" && <TasksTab c={c} />}
      </div>
    </div>
  );
}

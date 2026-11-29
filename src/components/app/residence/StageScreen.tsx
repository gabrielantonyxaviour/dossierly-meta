"use client";
import { useCaseData } from "../shell/case-data";
import { SetupCopy, useSetupT } from "./start/SetupCopy";
import type { CaseSnapshot, ResidenceStage } from "@/lib/case/types";
import type { T } from "@/lib/i18n/translate";
import { nextAppointment, openLetterDeadline } from "@/lib/residence/stage";
import { StageFrame } from "./StageFrame";
import { StartStage } from "./StartStage";
import { PrepareStage } from "./PrepareStage";
import { FileStage } from "./FileStage";
import { WaitingStage } from "./WaitingStage";
import { LetterStage } from "./LetterStage";
import { VisitStage } from "./VisitStage";
import { DecisionStage } from "./DecisionStage";
import { AfterStage } from "./AfterStage";
import { useAssistPage } from "../assistant/useAssistPage";

const SCREEN: Record<ResidenceStage, (p: { c: CaseSnapshot }) => React.ReactNode> = {
  start: StartStage, prepare: PrepareStage, file: FileStage, waiting: WaitingStage, letter: LetterStage, visit: VisitStage, decision: DecisionStage, after: AfterStage,
};

function title(t: T, stage: ResidenceStage, c: CaseSnapshot): string {
  if (stage === "letter") {
    return openLetterDeadline(c) ? t("titleLetterOpen") : t("titleLetter");
  }
  if (stage === "visit") return nextAppointment(c) ? t("titleVisit") : t("titleVisitNone");
  if (stage === "decision") return c.profile.decision ? t(c.profile.decision.outcome === "approved" ? "titleApproved" : "titleRefused") : t("titleDecision");
  return t(`title_${stage}`);
}

/** One residence stage screen with its loading and error states. */
export function ResidenceStageScreen({ stage }: { stage: ResidenceStage }) {
  const { snapshot } = useCaseData();
  useAssistPage({ page: "residence", entity: { kind: "stage", id: stage } });
  const content = <Stage stage={stage} />;
  return stage === "start" ? <SetupCopy fullName={snapshot?.profile.fullName}>{content}</SetupCopy> : content;
}

function Stage({ stage }: { stage: ResidenceStage }) {
  const t = useSetupT("residence");
  const Screen = SCREEN[stage];
  return <StageFrame stage={stage} title={(c) => title(t, stage, c)}>{(c) => <Screen c={c} />}</StageFrame>;
}

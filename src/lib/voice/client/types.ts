/* Public shape of useAgentCall (the voice hook), kept apart so the hook stays small. */
import type { CapturedItem, CoachNote, DocCard, RehearseFeedback, ServerEvent, TurnMetric, VoiceMode, VoiceTurn } from "../protocol";

export type IntakeResult = Omit<Extract<ServerEvent, { t: "intake" }>, "t">;

export type CallStatus = "idle" | "connecting" | "live" | "ended" | "error";

export interface AgentCallOptions {
  mode: VoiceMode;
  lang?: string;
  /** welcome: the server-generated opening line, spoken first. */
  script?: string;
  onEnd?: () => void;
  /** Extra fields for the session request (Mila's call: the open chat and the page in view). */
  extras?: () => Record<string, unknown>;
  /** Events this hook does not handle itself (Mila's call: thread, visual, ui_action). */
  onExtra?: (ev: ServerEvent) => void;
}

/** Live voice levels for a ring: the agent's playback and the person's microphone, 0–1, read per frame. */
export type CallLevels = { read: (now?: number) => { mila: number; you: number } };

export interface AgentCall {
  status: CallStatus;
  error: string | null;
  turns: VoiceTurn[];
  partial: string | null;
  /** Which half is hearing speech right now (counter): "user" = the user's language, "official" = Polish. */
  speaking: "user" | "official" | null;
  level: number;
  muted: boolean;
  metrics: TurnMetric[];
  coach: CoachNote[];
  docs: DocCard[];
  captured: CapturedItem[];
  feedback: RehearseFeedback | null;
  /** Intake mode: what the first spoken words saved to the profile. */
  intake: IntakeResult | null;
  userName: string | null;
  lang: string;
  clipBusy: boolean;
  /** Waiting for the user to allow the microphone. */
  micWaiting: boolean;
  start(): Promise<void>;
  stop(): void;
  sendText(text: string, as?: "user" | "official"): void;
  setMuted(m: boolean): void;
  playClip(i: number): Promise<void>;
  dismissDoc(docId: string): void;
  /** Tells the session which screen the person is on now (Mila's call); ignored by other modes. */
  sendPage(context: unknown): void;
  levels: CallLevels;
  /** When the session went live (ms), for the stopwatch. */
  connectedAt: number | null;
}

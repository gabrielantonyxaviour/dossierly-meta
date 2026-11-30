import type { speechProvider } from "../../model/roles";
import type { FetchLike } from "../../model/net";

export type { FetchLike };
export type SpeechProviderName = ReturnType<typeof speechProvider>;

export interface SpeechClip {
  bytes: Uint8Array;
  format: "wav" | "mp3";
  lang?: string;
  keyterms?: string[];
}

export interface AsrOptions {
  languageBias: string[];
  keywords: string[];
}

export interface AsrHandlers {
  onSpeechStart(): void;
  onPartial(text: string): void;
  /** Position of the last speech sample in the input stream, if known. */
  onSpeechEnd(audioMs: number | null): void;
  onFinal(text: string, turnId: string): void;
  onError(message: string): void;
  onClose(): void;
}

export interface LiveAsr {
  readonly sentMs: number;
  readonly isOpen: boolean;
  readonly state: string;
  readonly stats: { sent: number; dropped: number; received: number; last: string };
  connect(): Promise<void>;
  send(pcm: ArrayBuffer): void;
  close(): void;
}

interface SpeechProvider {
  readonly name: SpeechProviderName;
  readonly configured: boolean;
  readonly model: string;
}

export interface SttProvider extends SpeechProvider {
  readonly batchModel: string;
  transcribe(clip: SpeechClip, f?: FetchLike): Promise<{ text: string; language: string | null; model: string }>;
  live(options: AsrOptions, handlers: AsrHandlers, userId?: string): LiveAsr;
}

export interface SpeechInput {
  text: string;
  lang: string;
  role: "agent" | "official" | "tester";
  format: "pcm_16000" | "ulaw_8000" | "mp3";
  signal?: AbortSignal;
  userId?: string;
}

export interface TtsSession {
  stream(input: SpeechInput): AsyncGenerator<Uint8Array>;
  close(): void;
}

export interface TtsProvider extends SpeechProvider {
  openSession?(): TtsSession;
  stream(input: SpeechInput): AsyncGenerator<Uint8Array>;
}

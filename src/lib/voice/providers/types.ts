import type { SpeechProviderName } from "./chain";
import type { FetchLike } from "../../model/net";

export type { FetchLike };
export type { SpeechProviderName };

export interface SpeechTokens { tokensIn?: number; tokensOut?: number }

export interface SpeechClip {
  durationSec?: number;
  needs?: import("./selection").Need[];
  signal?: AbortSignal;
  userId?: string;
  bytes: Uint8Array;
  format: "wav" | "mp3";
  lang?: string;
  keyterms?: string[];
}

export interface AsrOptions {
  lang?: string;
  languagesRequired?: string[];
  languageBias: string[];
  keywords: string[];
}

export interface AsrHandlers {
  onReady?(): void;
  onSpeechStart(): void;
  onPartial(text: string): void;
  /** Position of the last speech sample in the input stream, if known. */
  onSpeechEnd(audioMs: number | null): void;
  onFinal(text: string, turnId: string): void;
  onError(message: string, status?: number, failure?: import("./http-failure").Failure): void;
  onTurnLost?(): void;
  /** The session may start a fresh recognition stream after a committed event. */
  onStreamError?(failure: import("./http-failure").Failure): boolean;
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
  transcribe(clip: SpeechClip, f?: FetchLike): Promise<{
    text: string; language: string | null; model: string; costUsd?: number; tokens?: SpeechTokens;
  }>;
  live(options: AsrOptions, handlers: AsrHandlers, userId?: string): LiveAsr;
}

export interface SpeechInput {
  exclude?: SpeechProviderName;
  /** Provider audio arrived, even if verification still holds it back. */
  onFirstAudio?(): void;
  onUsage?(costUsd: number, tokens?: SpeechTokens): void;
  onServed?(provider: SpeechProviderName, model: string): void;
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

"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../client/api";
import { subscribePerson } from "../../client/person";
import { Mic } from "./audio";
import { dictationLang, pcmToWav, wavBase64, type DictationLang } from "./dictation-audio";

export { dictationLang, pcmToWav } from "./dictation-audio";
type State = "idle" | "recording" | "transcribing" | "error";
const LIMIT_MS = 20_000;
const BYTES_PER_MS = 32;
const unavailable = "Speech recognition is unavailable. Please try again.";
const offline = "You are offline. Check your connection and try again.";
const tooLong = "The recording is too long. Try a shorter clip.";
type Recording = {
  mic: Mic; ctx: AudioContext; frames: ArrayBuffer[]; bytes: number; lang: DictationLang;
  timer?: ReturnType<typeof setTimeout>;
};

function release(r: Recording) {
  clearTimeout(r.timer);
  r.mic.stop();
  if (r.ctx.state !== "closed") void r.ctx.close().catch(() => {});
}

export function useDictation(language: DictationLang, onAutoText?: (value: string) => void) {
  const [state, setState] = useState<State>("idle");
  const [level, setLevel] = useState(0);
  const [elapsedMs, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const capture = useRef<Recording | null>(null);
  const request = useRef<AbortController | null>(null);

  const discard = useCallback(() => {
    const r = capture.current;
    capture.current = null;
    if (r) release(r);
    request.current?.abort();
    request.current = null;
  }, []);
  const cancel = useCallback(() => {
    discard();
    setState("idle");
    setText("");
    setError(null);
    setLevel(0);
    setElapsed(0);
  }, [discard]);
  useEffect(() => {
    const unsubscribe = subscribePerson(cancel);
    return () => { unsubscribe(); discard(); };
  }, [cancel, discard]);

  const stop = useCallback(async (): Promise<string> => {
    const r = capture.current;
    if (!r) return "";
    capture.current = null;
    release(r);
    setLevel(0);
    const ctl = new AbortController();
    request.current = ctl;
    setState("transcribing");
    try {
      if (!r.bytes) throw new Error(unavailable);
      const result = await api.asrTranscribe(wavBase64(pcmToWav(r.frames)), r.lang, ctl.signal);
      if (ctl.signal.aborted) return "";
      if (!result.ok) {
        if (result.status === 0) throw new Error(offline);
        if (result.status === 413) throw new Error(tooLong);
        throw new Error(unavailable);
      }
      if (!result.data.text?.trim()) throw new Error(unavailable);
      setState("idle");
      setText(result.data.text);
      return result.data.text;
    } catch (e) {
      if (!ctl.signal.aborted) {
        setError(e instanceof Error && [offline, tooLong].includes(e.message) ? e.message : unavailable);
        setState("error");
      }
      return "";
    } finally {
      if (request.current === ctl) request.current = null;
    }
  }, []);

  const start = useCallback(async () => {
    if (capture.current || request.current) return;
    setError(null);
    setText("");
    setLevel(0);
    setElapsed(0);
    let r: Recording | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
      const ctx = new AudioContext();
      const recording: Recording = { ctx, mic: new Mic(ctx), frames: [], bytes: 0, lang: dictationLang(language) };
      r = capture.current = recording;
      const autoStop = () => {
        if (capture.current === recording) void stop().then(value => { if (value) onAutoText?.(value); });
      };
      // Request permission and resume under the originating tap. The worklet delivers 16 kHz mono PCM16.
      await ctx.resume();
      if (capture.current !== recording) return;
      await recording.mic.start((frame, rms) => {
        if (capture.current !== recording) return;
        const bytes = Math.min(frame.byteLength, LIMIT_MS * BYTES_PER_MS - recording.bytes);
        recording.frames.push(bytes === frame.byteLength ? frame : frame.slice(0, bytes));
        recording.bytes += bytes;
        setElapsed(recording.bytes / BYTES_PER_MS);
        setLevel(previous => Math.min(1, Math.max(0, previous * 0.35 + rms * 0.65)));
        if (recording.bytes === LIMIT_MS * BYTES_PER_MS) autoStop();
      });
      if (capture.current !== r) { release(r); return; }
      setState("recording");
      r.timer = setTimeout(autoStop, LIMIT_MS);
    } catch (e) {
      if (r) {
        release(r);
        if (capture.current !== r) return;
        capture.current = null;
      }
      const name = (e as { name?: string })?.name;
      setError(name === "NotAllowedError" ? "Microphone access was blocked. Allow it and try again."
        : name === "NotFoundError" ? "No microphone was found on this device." : unavailable);
      setState("error");
    }
  }, [language, onAutoText, stop]);

  return { state, level, elapsedMs, error, text, start, stop, cancel };
}

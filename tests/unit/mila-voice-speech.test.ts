import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { caseClient } from "@/lib/case/client";
import { speechGuard } from "@/lib/voice/server/call-speech";
import { Speaker } from "@/lib/voice/server/speaker";
import { voiceFixture } from "./mila-voice-fixtures";

afterEach(() => vi.restoreAllMocks());

it.each([
  { lang: "en", date: "Your deadline is 2038-08-12.", advice: "You should appeal.",
    action: "I submitted the letter.", money: "The fee is 9876 PLN.", kept: "The letter is in your case." },
  { lang: "hi", date: "अंतिम तिथि १२ अगस्त २०३८ है।", advice: "आपको अपील करनी चाहिए।",
    action: "मैंने भुगतान कर दिया।", money: "शुल्क 9876 PLN है।", kept: "पत्र आपके केस में है।" },
])("guards $lang before speech and captions", async ({ lang, date, advice, action, money, kept }) => {
  const { create, replies, events } = await voiceFixture();
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  replies.mockImplementation(async (_env, args, hooks) => {
    expect(args.wholeSentences).toBe(true);
    for (const sentence of [date, advice, action, money, kept]) hooks.onSentence?.("SAY", sentence);
    return { model: "fixture", fields: {}, firstTokenMs: 0 };
  });
  const s = create(undefined, lang);
  await s.start();
  await vi.waitFor(() => expect(replies).toHaveBeenCalled());
  await s.finish("time_limit");
  expect(vi.mocked(Speaker.prototype.say).mock.calls.map(([, text]) => text)).toEqual([kept]);
  expect(events.flatMap(e => e.t === "turn" ? [e.turn.text] : [])).toEqual([kept, kept]);
  expect(log.mock.calls).toEqual(["G1", "G2", "G3", "G7"].map(guard => ["assistant_voice_trim", { guard }]));
});

it("speaks a grounded date in the call language and drops conflicting or incomplete dates", async () => {
  const { w } = await voiceFixture();
  const snapshot = await caseClient(w.a, w.env).snapshot();
  const guard = speechGuard(snapshot, "ru");
  expect(guard("Срок до 2026-12-14.")).toContain("14 декабря 2026");
  const english = speechGuard(snapshot, "en");
  expect(english("It's due on Monday, 2026-12-14.")).toContain("14 December 2026");
  expect(english("It's due on Tuesday, 2026-12-14.")).toBe("");
  expect(english("It's due on the eighteenth.")).toBe("");
});

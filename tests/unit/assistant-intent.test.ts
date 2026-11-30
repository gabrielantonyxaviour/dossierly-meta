import "./assistant-nolive";
import { expect, it } from "vitest";
import { fixedLine } from "@/lib/assistant/fixed-lines";
import { classifyAsk } from "@/lib/assistant/guide/intent";
import { baseInput } from "./assistant-fixtures";

const examples = [
  ["en", "Show me where to count my deadline", "Show me in the app how to count my deadline",
    "Tell me how to count my deadline", "When is the meeting?"],
  ["hi", "समय-सीमा कहाँ गिनूँ?", "समय-सीमा ऐप में दिखाओ", "समय-सीमा कैसे गिनूँ मुझे बताओ", "मेरी बैठक कब है?"],
  ["uk", "Де порахувати термін?", "Покажи в застосунку як порахувати термін",
    "Розкажи як порахувати термін", "Коли зустріч?"],
  ["ta", "காலக்கெடு எங்கே?", "காலக்கெடுவை செயலியில் காட்டு", "காலக்கெடு எப்படி எனக்குச் சொல்", "சந்திப்பு எப்போது?"],
] as const;
it.each(examples)("matches %s location, how-to, choices and ordinary asks", (locale, where, show, tell, plain) => {
  const ask = (text: string) => classifyAsk(baseInput({ locale, text }));
  expect(ask(where)).toEqual({ kind: "where" });
  expect(ask(fixedLine("assistant.prompt.help.3", locale))).toEqual({ kind: "how", walkthrough: "count_deadline" });
  for (const [route, phrase] of [["tell", tell], ["show", show]] as const)
    expect(ask(phrase)).toEqual({ kind: "chosen", route, walkthrough: "count_deadline" });
  expect(ask(plain)).toEqual({ kind: "plain" });
});
it("prioritizes explicit step and route state over wording and keeps unreleased jobs out of menus", () => {
  const choice = { walkthrough: "count_deadline", route: "show" } as const;
  expect(classifyAsk(baseInput({ text: "where?", route_choice: choice }))).toEqual({ kind: "chosen", ...choice });
  expect(classifyAsk(baseInput({ route_choice: choice, walkthrough: { id: "count_deadline", step: "date" } })).kind)
    .toBe("step");
  expect(classifyAsk(baseInput({ text: "How do I answer a summons?" })).kind).toBe("plain");
});

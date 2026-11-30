import "./assistant-nolive";
import { expect, it } from "vitest";
import { baseInput, deps, say, scripted } from "./assistant-fixtures";
import { go, setup } from "./assistant-turn-helpers";

it.each([
  ["en", "What is in my case?", "English", "Your letters are here."],
  ["en", "मेरे मामले में क्या है?", "Hindi", "आपके पत्र यहाँ हैं।"],
  ["hi", "Які листи у справі?", "Ukrainian", "Ваші листи тут."],
  ["en", "Какие письма в деле?", "Ukrainian", "Ваші листи тут."],
  ["uk", "என் வழக்கில் என்ன இருக்கிறது?", "Tamil", "உங்கள் கடிதங்கள் இங்கே உள்ளன."],
  ["ta", "What letters are in my case?", "Tamil", "உங்கள் கடிதங்கள் இங்கே உள்ளன."],
] as const)("uses the question's script and the %s interface for '%s'", async (locale, text, language, reply) => {
  const { env, account } = await setup();
  const model = scripted([() => say(reply)]);
  const { final } = await go(deps(env, account, account, { fetch: model.fetch }), baseInput({ text, locale }));
  expect(model.calls[0]?.system).toContain(`Write in ${language}.`);
  expect(final.text).toBe(reply);
});

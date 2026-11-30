import { TtsError } from "../server/tts";
import type { SpeechProviderName } from "./chain";
import type { Failure } from "./http-failure";

export class InterruptedSpeech extends TtsError {
  constructor(readonly provider: SpeechProviderName, readonly failure: Failure) {
    super("Speech output was interrupted", 502, failure);
  }
}

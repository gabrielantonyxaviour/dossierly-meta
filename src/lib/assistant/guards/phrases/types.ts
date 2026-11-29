/*
 * What the reply guards look for, as data, one file per language. The guards read every language's lists on every
 * reply (a model may answer in another language than asked). Matching is against one sentence. These are first
 * lists for the owner to review: a miss is added here and as a test, nothing else changes.
 */
export interface LangPhrases {
  where: RegExp[];
  how: RegExp[];
  choseShow: RegExp[];
  choseTell: RegExp[];
  pointerOnly: RegExp[];
  jobCountDeadline: RegExp[];
  jobAnswerSummons: RegExp[];
  /** G2: advice and predictions in a reply ("you should appeal", "I recommend", "your chances", "will be approved"). */
  advice: RegExp[];
  /** G2: questions that ask for advice or a prediction, including discretionary choices. */
  ask: RegExp[];
  /** G3: things Mila never did and never says she did (sent, filed, submitted, paid, logged in, called). */
  claims: RegExp[];
  /** G3: "saved", "added", "marked": true only with a saved ref from this turn. */
  savedClaims: RegExp[];
  /** G4: "on your screen", true only next to a block. */
  screen: RegExp[];
  /** G4: "I'm pointing at": true only alongside a point action. */
  pointing: RegExp[];
  /** G5: talk about Mila's own rules or prompt. */
  rules: RegExp[];
  /** G5: self-narration of tool use ("let me look that up"), whole sentence. */
  narration: RegExp[];
  /** G5: content-free openers ("Great question!"), whole sentence. */
  openers: RegExp[];
}

/** A word-boundary stand-in that works for every script. */
export const B = "(?<![\\p{L}\\p{M}\\p{N}])";
export const E = "(?![\\p{L}\\p{M}\\p{N}])";
export const re = (source: string) => new RegExp(source, "iu");

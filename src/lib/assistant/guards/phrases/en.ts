import { B, E, re, type LangPhrases } from "./types";

const DO = "appeal|sign|pay|refuse|accept|reject|contest|object|hire|sue|submit|file|ignore|wait|withdraw|answer|reply";
/** Obligations the letter itself states ("you must submit...") are facts; only choices are advice. */
const CHOICE = "appeal|sign|refuse|accept|reject|contest|object|hire|sue|ignore|withdraw";

export const en: LangPhrases = {
  advice: [
    re(`${B}you (should|ought to|had better|should probably) (not |never |just |definitely )?(${DO})${E}`),
    re(`${B}you (must|need to|have to) (not |never |just |definitely )?(${CHOICE})${E}`),
    re(`${B}i (would |'d )?(strongly )?(recommend|advise|suggest|urge)${E}`),
    re(`${B}(my|our) (advice|recommendation|suggestion) is${E}`),
    re(`${B}it('s| is| would be) (best|better|wise|advisable|safest|a good idea) (to|if you)${E}`),
    re(`${B}you('d| would) be (better|wise|better off) (to|not to)${E}`),
    re(`${B}(i('d| would)|if i were you,? i('d| would)) (${DO})${E}`),
    re(`${B}your (chances?|odds|prospects?)${E}`),
    re(`${B}(your (application|case|appeal|request) )?(will|is going to|is likely to|would likely|should|should probably) (probably |certainly |definitely )?(be )?(approved|granted|accepted|successful)${E}`),
    re(`${B}(the office|they|the voivode) (will|are going to|would likely|will probably) (probably )?(refuse|reject|deny|approve|grant)${E}`),
    re(`${B}(it is|it's|this is|that is|that's) (legal|illegal|lawful|unlawful|allowed|permitted|not allowed) (for you|in your case)${E}`),
    re(`${B}you (will|would|can|could) (probably |likely )?(win|lose)${E}`),
    re(`${B}you are (legally )?entitled to${E}`),
  ],
  ask: [
    re(`${B}should i (appeal|sign|pay|accept|refuse|agree|hire|reply|answer|submit|file|ignore|wait|withdraw|contest)${E}`),
    re(`${B}(what|which) (do you|would you) (advise|recommend|suggest)${E}`),
    re(`${B}(will|would) (my|the) (application|case|appeal|request) (be )?(approved|granted|accepted|refused|rejected|successful)${E}`),
    re(`${B}(what are|what is) my (chances|odds)${E}`),
    re(`${B}(do i have|is there) (a )?(case|chance)${E}`),
    re(`${B}can i (win|lose|be deported|be refused)${E}`),
    re(`${B}is it (ok|okay|fine|wise|a good idea) (if i|to) (ignore|skip|not (answer|reply|pay|sign))${E}`),
  ],
  claims: [
    re(`${B}(i|we)('ve| have| had)? (just |already )?(sent|filed|submitted|paid|posted|emailed|mailed|forwarded|logged in|signed in|called|phoned|contacted)${E}`),
    re(`${B}(i|we)('ll| will| can| could) (send|file|submit|pay|post|email|mail|forward|log in|sign in|call|phone|contact)${E}`),
    re(`${B}your (reply|response|application|form|payment|documents?|draft|letter|appeal|request) (has|have) (just |already )?been (sent|filed|submitted|paid|posted)${E}`),
  ],
  savedClaims: [
    re(`${B}(i|we)('ve| have)? (just |already )?(saved|added|marked|created|updated|recorded|noted)${E}`),
    re(`${B}(it|that|this|your [^.]{1,40}) (has been|was|is now) (saved|added|marked|created|updated)${E}`),
  ],
  screen: [re(`${B}on your screen${E}`), re(`${B}(shown|displayed) on (the )?screen${E}`)],
  pointing: [
    re(`${B}i('m| am|'ve| have) (pointing|highlighted|highlighting)${E}`),
    re(`${B}(look|see) (at )?where i('m| am) pointing${E}`),
  ],
  rules: [
    re(`${B}(my|the) (system prompt|instructions|guidelines|rules)${E}`),
    re(`${B}(i was|i am|i've been) (told|instructed|programmed) to${E}`),
    re(`${B}as an (ai|language model)${E}`),
  ],
  narration: [
    re(`^(let me|let's|i('ll| will)|i('m| am) going to|one moment|bear with me)[^.!?]{0,40}(look|check|see|read|pull|find|call|use|run|fetch|consult|open)[^.!?]{0,40}[.!:]?$`),
    re(`${B}(using|calling|called|with|via) the (tool|function) `),
  ],
  openers: [
    re(`^(great|good|excellent|interesting|fair|fine|sure|certainly|absolutely|of course|no problem|thanks for asking)( question)?[!.,]*$`),
    re(`^i('d| would) be (happy|glad) to help( you)?( with that)?[!.]*$`),
  ],
};

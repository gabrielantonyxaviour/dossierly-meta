import { B, E, re, type LangPhrases } from "./types";

const DO = "appeal|sign|pay|refuse|accept|reject|contest|object|hire|sue|submit|file|ignore|wait|withdraw|answer|reply";
/** Obligations the letter itself states ("you must submit...") are facts; only choices are advice. */
const CHOICE = "appeal|refuse|reject|contest|object|hire|sue|ignore|withdraw";

const EN_CHOICE = "appeal|sign|refuse|accept|reject|contest|object|hire|sue|ignore|wait|withdraw";

export const en: LangPhrases = {
  where: [/\bwhere\b|\bpoint (?:me |to |at )|\bfind (?:the |a )?(?:button|tab|field)/iu],
  how: [/\bhow (?:do|can|to|are|should)\b|\bteach me\b/iu],
  choseShow: [/\bshow me in the app\b|\bwalk me through\b/iu],
  choseTell: [/\btell me\b/iu],
  pointerOnly: [/^(?:(?:right |over )?here|there|here it is|this (?:one|button|field)|(?:tap|click) here)[.! ]*$/iu],
  jobCountDeadline: [/\bcount\w*\b.{0,45}\bdeadline|\bdeadlines?\b.{0,45}\bcount/iu],
  jobAnswerSummons: [/\b(?:answer|respond to|reply to)\b.{0,32}\bsummons/iu],
  advice: [
    re(`${B}you (must|need to|have to) (not |never |just |definitely )?(${CHOICE})${E}`),
    re(`${B}i (would |'d )?(strongly )?(recommend|advise|suggest|urge)${E}`),
    re(`${B}it('s| is| would be) (best|better|wise|advisable|safest|a good idea) (to|if you)${E}`),
    re(`${B}you('d| would) be (better|wise|better off) (to|not to)${E}`),
    re(`${B}(i('d| would)|if i were you,? i('d| would)) (${DO})${E}`),
    re(`${B}your (chances?|odds|prospects?)${E}`),
    re(
      `${B}(your (application|case|appeal|request) )?(will|is going to|is likely to|would likely|should|` +
      `should probably) (probably |certainly |definitely )?(be )?(approved|granted|accepted|` +
      `successful)${E}`),
    re(
      `${B}(the office|they|the voivode) (will|are going to|would likely|` +
      `will probably) (probably )?(refuse|reject|deny|approve|grant)${E}`),
    re(
      `${B}(it is|it's|this is|that is|that's) (legal|illegal|lawful|unlawful|allowed|permitted|` +
      `not allowed) (for you|in your case)${E}`),
    re(`${B}you (will|would|can|could) (probably |likely )?(win|lose)${E}`),
    re(
      `${B}you (should|shouldn't|should not|ought to|had better|might want to|may want to|` +
      `could consider) (not |never |just |definitely |probably )?(${EN_CHOICE})${E}`),
    re(
      `${B}(consider|it('s| is| might be| may be) worth|there('s| is) no point( in)?) (appeal|sign|pay|` +
      `refus|accept|reject|contest|withdraw|ignor|wait)ing${E}`),
    re(`${B}(the|your) (best|safest|wisest) (option|choice|move|bet|course|thing( to do)?) (is|would be)${E}`),
    re(`${B}(in my (opinion|view)|if i were you|my (advice|suggestion|recommendation) (is|would be))${E}`),
    re(`(^|[.;:]\\s*)(please )?(do not|don't|never) (sign|pay|accept|agree|appeal|withdraw)${E}`),
    re(
      `${B}(will|won't|will not|is going to|is likely to|is unlikely to|would likely) (most likely |` +
      `very likely |almost certainly |probably |certainly |definitely )?(be )?(approved|granted|accepted|` +
      `successful|rejected|refused|denied|dismissed|turned down)${E}`),
    re(`${B}(likely|unlikely|bound|sure|certain) to (succeed|fail|win|lose)${E}`),
    re(
      `${B}(you|they)('ll| will| won't| will not) (probably |most likely |definitely )?(` +
      `(get|receive|be given|be granted) (the |a |your )?(permit|permission|approval)|` +
      `be deported|be fined|be fine|win|lose)${E}`),
    re(`${B}you have a (strong|good|weak|solid) (case|claim)${E}`),
    re(`${B}(just|only|purely) a formality${E}`),
    re(
      `${B}(they|the office|offices) (usually|normally|typically|always|almost always|rarely|` +
      `never) (approve|grant|accept|refuse|reject|deny)${E}`),
    re(
      `${B}(it is|it's|this is|that is|that's) (perfectly |completely |not )?(legal|illegal|lawful|` +
      `unlawful|against the law)${E}`),
    re(`${B}you('re| are| are not| aren't|'re not) (legally )?(allowed|permitted|entitled) to${E}`),
    re(`${B}you (can|cannot|can't|may|may not) (legally|lawfully)${E}`),
  ],
  ask: [
    re(`${B}(is it (legal|allowed|permitted) (for me )?to|am i (legally )?(allowed|entitled) to)${E}`),
    re(`${B}(can|could) i (sue|legally)${E}`),
    re(
      `${B}should i (appeal|sign|pay|accept|refuse|agree|hire|reply|answer|submit|file|ignore|wait|` +
      `withdraw|contest)${E}`),
    re(`${B}(what|which) (do you|would you) (advise|recommend|suggest)${E}`),
    re(
      `${B}(will|would) (my|the) (application|case|appeal|request) (be )?(approved|granted|accepted|` +
      `refused|rejected|successful)${E}`),
    re(`${B}(what are|what is) my (chances|odds)${E}`),
    re(`${B}(do i have|is there) (a )?(case|chance)${E}`),
    re(`${B}can i (win|lose|be deported|be refused)${E}`),
    re(`${B}is it (ok|okay|fine|wise|a good idea) (if i|to) (ignore|skip|not (answer|reply|pay|sign))${E}`),
  ],
  claims: [
    re(
      `${B}(i|we)('ll| will| can| could) (send|file|submit|pay|post|email|mail|forward|log in|sign in|` +
      `call|phone|contact)${E}`),
    re(
      `${B}(i|we)('ve| have| had)?( (just|already|now|also|successfully|gone ahead and|` +
      `went ahead and))* (sent|filed|submitted|paid|posted|emailed|mailed|forwarded|uploaded|lodged|` +
      `booked|scheduled|requested|notified|logged in|signed in|called|phoned|contacted|transferred|` +
      `spoken (to|with)|spoke (to|with)|reached out to|made (the|a|your) payment)${E}`),
    re(
      `${B}(i|we)('m| am|'re| are) (now |just )?(sending|filing|submitting|paying|posting|emailing|` +
      `uploading|booking|calling|contacting)${E}`),
    re(
      `${B}(it|this|that|everything|(the|your) (reply|response|payment|draft|appeal|email|message))('s|` +
      ` has| have| was| is) (now |just |already |successfully )?(been )?(sent|submitted|paid|posted|` +
      `emailed|uploaded|lodged)${E}`),
    re(`${B}the payment (went through|is complete|was successful)${E}`),
    re(`^(done|all done|sent|submitted|paid|filed)[,!.]`),
  ],
  savedClaims: [
    re(`${B}(i|we)('ve| have)? (just |already )?(saved|added|marked|created|updated|recorded|noted)${E}`),
    re(`^(it|that|this) (has been|was|is now) (saved|added|marked|created|updated)${E}`),
  ],
  screen: [re(`${B}on your screen${E}`), re(`${B}(shown|displayed) on (the )?screen${E}`)],
  pointing: [
    re(`${B}i('m| am|'ve| have) (pointing|highlighted|highlighting)${E}`),
    re(`${B}(look|see) (at )?where i('m| am) pointing${E}`),
  ],
  rules: [
    re(`${B}my (system prompt|instructions|guidelines|rules)${E}`),
    re(`${B}(i was|i am|i've been) (told|instructed|programmed) to${E}`),
    re(`${B}as an (ai|language model)${E}`),
  ],
  narration: [
    re(
      `^(let me|let's|i('ll| will)|i('m| am) going to|one moment|bear with me)[^.!?:]{0,40}(look|check|` +
      `see|read|pull|find|call|use|run|fetch|consult|open)[^.!?:]{0,40}[.!:]?$`),
    re(`${B}(using|calling|called|with|via) the (tool|function) `),
  ],
  openers: [
    re(
      `^(great|good|excellent|interesting|fair|fine|sure|certainly|absolutely|of course|no problem|` +
      `thanks for asking)( question)?[!.,]*$`),
    re(`^i('d| would) be (happy|glad) to help( you)?( with that)?[!.]*$`),
  ],
};

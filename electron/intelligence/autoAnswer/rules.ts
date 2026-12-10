/**
 * Auto Answer's local rules: what can be decided about the other person's
 * speech from the words alone, for free and at once.
 *
 *   drop     nothing to answer (noise, thanks, "one second", agenda, logistics)
 *   ask      a clear question or instruction to the user: answer without asking a model
 *   unclear  everything between; `cue` says how much it looks like an ask and
 *            decides when the judge cannot
 *
 * Pure: same text and context in, same verdict out.
 */
import {
    AUX_SECOND_PERSON, CLAUSE_INTERROGATIVE, IMPERATIVE_ASK, SOCIAL_PLEASANTRY, TASK_DIRECTIVE, WAIT_IDIOM, WH_NOUN_AUX,
} from '../../llm/questionShapes';
import { isOnlySmallTalk } from '../../llm/smallTalk';
import { cleanText, sentencesOf, wordsOf } from './text';

export interface RuleContext {
    /** The recogniser does not promise question marks, so a missing one says nothing. */
    punctuationUnavailable?: boolean;
    /** The user spoke, or an answer was shown, in the last minute: "And SQL?" has something to follow. */
    midConversation?: boolean;
    /** The user's first name, when known. */
    userName?: string | null;
}

export interface RuleVerdict {
    kind: 'drop' | 'ask' | 'unclear';
    reason: string;
    /** 0 to 1: how much this looks like something the user is expected to answer. */
    cue: number;
    /** False while the sentence (or an announced list, or a scenario with no request yet) is unfinished. */
    complete: boolean;
    /** Leans on what came before ("and for writes?"). */
    followUp: boolean;
    act: 'question' | 'directive' | 'statement' | 'noise';
}

// ── whole-line noise ─────────────────────────────────────────────────────────

const ACK_WORDS = new Set(('ok okay okey kay yeah yes yep yup no nope right alright all great good nice cool perfect awesome excellent amazing '
    + 'fantastic wonderful interesting fascinating sure absolutely exactly correct indeed true gotcha got it i see that makes sense make sounds sound fair enough '
    + 'thanks thank you so much very cheers mm mhm mmhmm mm-hmm mm-hm uh-huh hmm hm uh um uhhuh huh ah oh wow well and but then again bye goodbye hello hi hey '
    + "that's thats it's its love lovely impressive understood noted fine really a lot for sharing was of course please sorry ha haha").split(' '));

/** Words that only ever ask for more ("why?"), so a one or two word turn still counts. */
const SHORT_ASK = /^(?:(?:and|but|so|ok(?:ay)?|right|well|oh)[,\s]+)*(?:why(?: (?:not|so|is that|that|him|her|them|it))?|how(?: (?:so|come|exactly|is that))?|like what|such as(?: what)?|for (?:example|instance)|meaning(?: what)?|who|when|where|which(?: one)?|what (?:else|for|then|about (?:it|that)|happened(?: then| next)?|next)|(?:anything|something) else|and then(?: what)?|in what (?:way|sense)|since when|says who)[\s?.!]*$/i;

/** What speech models write for silence or music. */
const HALLUCINATION = /^(?:thank(?:s| you)(?: so much| very much)? for (?:watching|listening|viewing)(?: (?:this|the|my) video)?|please (?:like and )?subscribe(?: to (?:my|the|our) channel)?|(?:don't forget to )?like and subscribe|subtitles? (?:by|made by|created by) .*|(?:transcribed|captions?|captioned) by .*|see you (?:in the )?next (?:time|video)|you|the|bye(?: bye)*|i'm sorry|www\..*|\.+)[\s.!?]*$/i;

/** The same word or short phrase over and over. */
function isStutterLoop(words: string[]): boolean {
    if (words.length < 5) return false;
    return new Set(words).size <= Math.max(1, Math.floor(words.length / 5));
}

// ── sentence level ───────────────────────────────────────────────────────────

/** Openers that carry no meaning of their own. */
const LEAD_IN = /^(?:(?:ok(?:ay)?|so|and|but|now|next|alright|all right|right|great|cool|good|perfect|awesome|excellent|interesting|nice|lovely|well|yeah|yes|yep|sure|um+|uh+|er+|hmm+|mm+|oh|ah|actually|basically|then|also|plus|or|first(?:ly| of all| off)?|finally|lastly|second(?:ly)?|third(?:ly)?|hey|hi|hello|thanks|thank you|got it|gotcha|fair enough|(?:that |it )?makes sense|let's see|just|maybe|perhaps|please|i guess|i mean|you know|curious|anyway|sorry|again|in that case|by the way|to (?:start|begin|kick (?:us|things) off|confirm|clarify|be clear)|for (?:example|instance)|with that|on that note|because)(?:[,.!:;-]+\s*|\s+))+/i;

/** "My next question is…", "let me ask you this:". What follows is the question. */
const QUESTION_INTRO = /^(?:(?:my|the|a|an|one|your)\s+)?(?:first|next|last|final|second|third|other|another|quick|follow-?up|big|main|real|one more|one last)?\s*(?:question|one)(?:\s+(?:i have|i had|for you|here|is|was|would be|then))*\s*[,:.-]?\s+(?=\w)|^let me (?:just )?ask (?:you )?(?:this|something|a (?:quick )?question|another (?:one|question)|one more(?: thing)?)\s*[,:.-]?\s*|^(?:(?:the |one )(?:last |other )?thing )?i(?:'m| am)? (?:just )?(?:want(?:ed)?|going|have) (?:to ask|a (?:quick )?question)(?: you)?(?: (?:is|was|for you))?\s*[,:.-]?\s*/i;

const WH = /^(?:what|which|who|whom|whose|where|when|why|how)\b/i;
const WH_AUX = /^(?:what|which|who|whom|whose|where|when|why|how)(?:'(?:s|re|d|ll|ve)\b|\s+(?:is|are|was|were|do|does|did|would|could|can|should|will|have|has|had|might|may|must|am|isn't|aren't|don't|doesn't|didn't|wouldn't|couldn't|can't|won't|haven't)\b)/i;
/** "What I mean is", "which is why", "when we started": a wh word that asks nothing. */
const WH_STATEMENT = /^(?:which (?:is|was|are|means|makes|i|we)\b|what(?:'s| is| was)? (?:i|we|they|he|she|it)\b(?!.*\?)|what(?:'s| is) (?:more|great|nice|interesting|important|cool|key)\b|how (?:i|we|they|it|this|that)\b|where (?:i|we|they|it)\b|who (?:i|we|they)\b|why (?:i|we|they|it|this|that)\b(?!\s*\?)|when (?:i|we|they|it|the|he|she|there|that|this)\b)/i;
const WH_OPEN = /^(?:how (?:many|much|long|often|far|big|soon|well|familiar|comfortable|confident|experienced|strong|deep|fast|large|hard|come|about|to|else|exactly|specifically)\b|what (?:about|if|else|kinds?|types?|sorts?|made|makes|happens|happened|drives|drove|motivates|motivated|brings|brought|led|gets|got|caused|went|excites|interests|attracted|exactly|specifically|sets|worked|comes|came|to|not)\b|why (?:not|you|us|now|this|that|leave|did|[a-z]+ing)\b|who (?!i\b|we\b|they\b|he\b|she\b|it\b|are we\b)\w+)/i;
const WH_ANY_AUX = /^(?:what|which|whose|how)\s+(?:[\w'+#.-]+\s+){1,4}?(?:is|are|was|were|do|does|did|will|would|should|can|could|has|have|had|might)\b/i;

const AUX_LEAD = /^(?:can|could|would|will|do|does|did|are|is|were|was|have|has|had|should|shall|may|might|am|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|haven't|hasn't|wouldn't|couldn't|won't|can't|shouldn't|ain't)\s+(?:you|we|i|they|he|she|it|there|that|this|these|those|the|your|any|anyone|anybody|everyone|everybody|our|my|a|an)\b/i;

const IMPERATIVE = /^(?:(?:can|could|would|will) you\s+)?(?:please\s+|just\s+|briefly\s+|quickly\s+|maybe\s+|go ahead and\s+|try to\s+|feel free to\s+|also\s+|then\s+)*(?:tell (?:me|us)|walk (?:me|us)|talk (?:me|us)|take (?:me|us) (?:through|back|inside)|talk (?:a (?:bit|little) )?(?:more )?about|talk (?:to me|through)|speak (?:to|about)|describe|explain|elaborate|expand on|go (?:deeper|into|through|over)|dig into|dive into|give (?:me|us)|show (?:me|us)|share|introduce yourself|define|compare|contrast|summari[sz]e|outline|list|name|pick|choose|rank|rate|convince|sell me|pitch|start (?:by|with|from)|begin (?:by|with)|discuss|consider|evaluate|justify|prove|derive|predict|teach me|help me understand|clarify|run (?:me|us) through|state|identify|propose|recommend|suggest|defend|argue)\b/i;
const PRODUCE = /^(?:(?:can|could|would|will) you\s+)?(?:please\s+|just\s+|now\s+|go ahead and\s+|then\s+|try to\s+|let's\s+)*(?:design|implement|write|code(?: up)?|build|solve|sketch|optimi[sz]e|refactor|debug|fix|estimate|find|return|print|compute|calculate|merge|sort(?! of\b)|reverse|invert|traverse|create|draw|model|architect|diagram|convert|parse|group|count|remove|detect|determine|check (?:if|whether)|add|extend|modify|change|improve|test|simplify|rewrite|trace|analy[sz]e|output|generate|validate|handle|support|query|select|delete|update|insert|deploy|scale|whiteboard|rate-limit)\b(?=\s+\S)/i;
const TASK_ASSIGN = /\b(?:i(?:'d| would) (?:like|love|want) you to|i want you to|we(?:'d| would)? (?:like|want) you to|i need you to|your (?:task|job|goal|challenge|assignment) (?:is|will be|would be)|the (?:task|goal|challenge|problem|exercise) (?:here )?is to|you(?:'ll| will)? (?:need|have) to|you(?:'re| are) (?:asked|going) to (?:write|design|build|implement|create|code|solve)|we need (?:you to|an? (?:function|algorithm|api|system|service|class|query|method|endpoint|schema))|see if you can|how you(?:'d| would))\b/i;

/** Asks said politely: "I'd love to hear…", "I'm curious how…", "if you could walk us through…". */
const SOFT_ASK = /\b(?:i(?:'d| would) (?:like|love|want)(?: for you)? to (?:hear|know|understand|learn|dig|get (?:a (?:sense|feel)|your|to know)|see how|ask|talk about your|explore)|(?:i|we) want(?:ed)? to (?:hear|know|understand|learn|dig into|ask|talk about your|get (?:a (?:sense|feel)|your))|(?:i'm|i am|we're|we are)(?: just| really| also)? (?:curious|interested|wondering|keen)|i was (?:just )?(?:wondering|curious|hoping)|i(?:'d| would) be (?:curious|interested)|(?:if|maybe|perhaps) you (?:could|can|would|might)(?: just| maybe| briefly| please)? (?:tell|walk|explain|describe|give|share|talk|show|write|elaborate|expand|start|take|introduce)|you (?:can|could|may|might) (?:just |maybe )?(?:start|begin|go ahead and (?:start|tell)|tell us|tell me|walk (?:me|us))|why don't you|how about you|love (?:for you )?to hear|let me know (?:what|how|which|your|why|where)|your (?:thoughts|take|opinion|view|approach) (?:on|about|to|there)|(?:any|what) (?:thoughts|questions)|do you have any questions|talk about your|about yourself)\b/i;

const LETS_TASK = /^let's (?:design|build|write|solve|implement|code|say you|talk about (?:your|a time|how you|why you)|hear (?:about|it|from you)|start with (?:your|you|an? intro)|go (?:deeper|through your)|dig into|discuss (?:your|how))\b/i;
const LETS = /^let's\b/i;

const SCENARIO = /^(?:(?:let's |let us )?(?:say|suppose|imagine|assume|pretend|consider)\b|you(?:'re| are|'ve been| have been| were)? (?:given|handed|have|joining|on call|working)\b|given\b|there(?:'s| is| are)\b|we have an?\b|here(?:'s| is)\b|picture this)/i;

/** "Give me two minutes on your background", "take a minute to walk me through it": a length, not a wait. */
const TIMED_ASK = /^(?:please |just |maybe )*(?:give (?:me|us)|gimme|take|spend) (?:[\w-]+ ){1,4}?(?:seconds?|minutes?|mins?) (?:(?:on|about) (?!(?:this|that|it|my|mute|hold|me|here)\b)\w|(?:to |and )?(?:tell|walk|talk|introduc\w+|describ\w+|explain\w*|going (?:over|through)|go (?:over|through))\b)/i;

/** Goodbyes and thanks at the end of the call. Read on the whole sentence: the opener stripper would leave "so much for your time". */
const CLOSING = /^(?:(?:ok(?:ay)?|so|well|and|great|perfect|awesome|alright|all right|cool)[,.!\s]+)*(?:(?:thanks|thank you)(?: (?:so|very) much| a lot| again)*(?: for (?:your time|joining|coming|taking the time|speaking|talking|chatting|meeting|being here)\b[^?]*)?|(?:it was |it's been )?(?:so |really |very )?(?:nice|great|good|lovely|a pleasure) (?:to (?:meet|talk|speak|chat)|meeting|talking|speaking|chatting)\b[^?]*|have a (?:good|great|nice|lovely|wonderful) [^?]*|(?:talk|speak|see you) (?:soon|later)[^?]*|take care[^?]*|(?:we'll|we will|i'll|i will|someone will) be in touch\b[^?]*|(?:good)?bye(?: (?:bye|now|for now))*)[\s.!,]*$/i;

/** The person is busy, not asking: "let me share my screen". Apple Speech writes "one second" as "12nd" (1 + 2nd). */
const SELF_BUSY = /^(?:let me (?:just )?(?:quickly )?(?:share|pull|open|find|grab|see|bring|get|load|switch|look|take|think|make sure|start|write|paste|copy|type|read|scroll|check|stop|turn|mute|unmute|fix|jot|note|note that|put|set|go|close|finish|move|do|try|drink|sip|ping|text|call|log)\b|(?:i'm|i am) (?:just )?(?:going to|gonna) (?:share|pull|open|find|grab|paste|type|mute|take (?:some )?notes?|send|drop|stop)\b|(?:just )?(?:(?:give me|gimme|allow me|need) )?(?:just )?(?:one|a|two|1|2)\s?(?:quick )?(?:sec(?:ond)?s?|2nds?|moments?|minutes?|mins?)\b(?!.*\b(?:tell|describe|explain|(?:on|about) (?:you|your|yourself|the))\b)|hold on\b|hang on\b|bear with me|wait(?: a (?:sec|second|minute|moment))?[\s.,!]*$|sorry about (?:that|this)|excuse me|(?:i'll|i will|i'm|i am) be right back|brb\b)/i;

/** About the call itself. The answer is not something an assistant can write. */
const LOGISTICS = /\b(?:hear (?:me|us|that|you)|see (?:my|the|your) (?:screen|editor|doc(?:ument)?|whiteboard|link|chat|shared|video|camera|slides?|browser|terminal|window)|see (?:me|us|it) (?:now|ok(?:ay)?|all ?right|fine)|shar(?:e|ing) (?:your|my|the) (?:screen|tab|window|editor)|turn(?:ing)? (?:on|off|up|down) (?:your|my|the)|(?:turn|switch) (?:your|the) (?:camera|video|mic|microphone)|(?:on )?(?:un)?muted?\b|speak (?:up|louder|slower|closer)|a (?:bit|little) (?:louder|slower|closer)|(?:repeat|say) (?:that|it|the question|yourself)(?: again| one more time)?|come again|(?:didn't|did not|couldn't|could not) (?:quite )?(?:catch|hear)|breaking up|cut(?:ting)? out|lagg(?:ing|y)|(?:bad|poor|unstable) connection|frozen|(?:send|drop|paste|put|post) (?:you |it |that |this )?(?:the |a |my )?(?:link|it|that|this)?\s*(?:in|into|to) (?:the )?(?:chat|zoom|meet)|(?:open|click|join|got|get|see) (?:up )?(?:the|that|this|my) (?:link|invite|meeting|call)|(?:see|check|look (?:at|in)) the chat|coderpad|hacker ?rank link|(?:good|okay|ok|ready) to (?:go|start|begin|get started|continue|move on)|(?:are|you) (?:you )?ready\b(?! to (?:walk|tell|describe|explain|talk|share|dive))|shall we (?:start|begin|get started|continue|move on|jump|dive)|record(?:ing)? (?:this|the) (?:call|meeting|interview|session)|waiting (?:for|on)|(?:running|be) (?:a (?:bit|few|couple) )?(?:minutes )?late|tell me (?:when|if|once) you|let me know (?:when|if|once)|stop me if|can you still|is this a good time|have (?:a )?(?:hard stop|enough time))\b/i;

/** Leave to do something, not a request: "you can use any language you like". */
const GRANT = /^(?:feel free|you(?:'re| are)? (?:can|may|could|welcome|free|allowed)|take (?:your time|a (?:minute|moment|second|look|few))|no (?:rush|worries|problem|pressure|need)|whenever you(?:'re| are)|don't (?:worry|feel)|it's (?:ok(?:ay)?|fine|up to you|totally fine|all good)|that's (?:ok(?:ay)?|fine|alright)|there(?:'s| is|'re| are) no (?:right|wrong|trick|rush|need)|any language|either (?:way|is fine)|go ahead|go for it|go on|keep going|continue|carry on|please (?:go ahead|continue)|after you|you go first|i'm not looking for|we don't need)\b/i;

/** What the speaker will do, or how the session runs. */
const AGENDA = /^(?:i(?:'ll| will| am going to|'m going to|'m gonna| just want(?:ed)? to (?:start|give|introduce|set|thank|say|make sure|flag|mention|let)|(?:'d| would) like to (?:start|begin|introduce|give|tell|thank|welcome|move|spend)|'ve got| have (?:a (?:few|couple|bunch|list)|some|three|two|several)(?: of)? (?:questions|things))|we(?:'ll| will|'re going to| are going to|'re gonna| can (?:start|begin|move|talk|come|get|discuss|go)|'ve got| have (?:about|around|roughly|an hour|\d+|thirty|forty|fifteen|twenty|a (?:few|couple)))|(?:the|this|today's|our) (?:agenda|plan|format|structure|interview|session|call|round|next (?:round|step)|process)\b|before (?:we|i)\b|let me (?:tell|give|walk|explain|introduce|start|describe|talk|begin|set|recap|summari[sz]e|preface)|let's (?:move|get started|start|begin|jump|dive|go ahead|switch|continue|take|circle|come back|park|table|wrap|see|pause|do this|get into|shift)|moving on|that(?:'s| is) (?:all|it|everything)|my name(?:'s| is)|i(?:'m| am) (?:the|a|an|[A-Z])|(?:a (?:bit|little) )?about (?:me|us|the (?:role|team|company)))/i;
const DEFERRED = /\b(?:(?:get|come|circle|go) (?:back )?(?:in)?to (?:that|it|this)(?: \w+){0,3} (?:later|in a (?:bit|minute|moment|second)|shortly|soon|next)|(?:talk|chat|discuss|cover|speak|touch)(?: \w+){0,5} (?:later|at the end|in a (?:bit|minute|moment)|next (?:time|round|week))|(?:we'll|we will|i'll|i will|we can) (?:come|circle|get) (?:back )?to|(?:save|hold|park) (?:that|it|this|your)|don't (?:answer|need to answer|have to answer)|not (?:a question|right now)|(?:you'll|you will) have (?:time|a chance)|(?:at|toward|towards) the end)\b/i;

const TAG_END = /[,.\s](?:right|ok(?:ay)?|yeah|correct|yes|no|you know|huh|fair|cool|isn't it|aren't you|don't you|doesn't it|didn't you|wasn't it|haven't you|won't you|wouldn't you)\s*\?$/i;
const COMPREHENSION_CHECK = /^(?:(?:does|did|do) (?:that|this|it|all that|all of that|any of that) (?:make|sound|help|work|answer|seem)\b.*|make sense|makes sense|sounds? (?:good|okay|ok|fair|like a plan)|(?:is|was) (?:that|this|it|everything) (?:clear|ok(?:ay)?|fair|alright|all right|good|fine)(?: (?:so far|with you|for you))?|(?:you )?(?:with|follow(?:ing)?) me|are you (?:with|following) me|(?:you )?know what i mean|see what i mean|good so far|all (?:good|clear)|are we good)\s*[?.!]*$/i;
const NOTHING_QUESTION = /^(?:sorry|pardon(?: me)?|hello|really|seriously|yeah|right|ok(?:ay)?|huh|what|no|yes|is it|did you|are you|do you|oh really|is that so|is that right)\s*\?+$/i;

function stripLead(sentence: string): { text: string; intro: boolean; followUp: boolean } {
    const followUp = /^(?:and|but|or|also|plus|then|so)\b/i.test(sentence);
    let text = sentence;
    let intro = false;
    for (let i = 0; i < 4; i++) {
        const before = text;
        // A one-word rest ("right?") is the sentence itself, not an opener.
        const lead = text.replace(LEAD_IN, '');
        if (lead) text = lead;
        const asked = text.replace(QUESTION_INTRO, '');
        if (asked !== text && asked) { text = asked; intro = true; }
        // "Drew, can you…"
        text = text.replace(/^[A-Z][\p{L}'-]+,\s+(?=\S)/u, (m, offset: number) => (offset === 0 ? '' : m));
        if (text === before) break;
    }
    return { text: text.trim(), intro, followUp };
}

type SentenceKind = 'ask' | 'directive' | 'soft' | 'maybe' | 'scenario' | 'statement' | 'noise' | 'logistics' | 'check' | 'grant' | 'agenda';
interface SentenceRead { kind: SentenceKind; cue: number; followUp: boolean; }

function readSentence(raw: string, ctx: RuleContext): SentenceRead {
    const marked = /\?\s*["')]*$/.test(raw);
    const words = wordsOf(raw);
    const { text, intro, followUp } = stripLead(raw);
    const of = (kind: SentenceKind, cue: number): SentenceRead => ({ kind, cue, followUp });
    if (words.length === 0) return of('noise', 0);
    if (SHORT_ASK.test(raw) && (marked || ctx.midConversation)) return { kind: 'ask', cue: 0.85, followUp: true };
    if (NOTHING_QUESTION.test(text)) return of('noise', 0.05);
    if (words.every((w) => ACK_WORDS.has(w))) return of('noise', 0);
    if (COMPREHENSION_CHECK.test(text)) return of('check', 0.1);
    if (CLOSING.test(raw)) return of('noise', 0.05);
    if (TIMED_ASK.test(text)) return of('directive', 0.9);
    if (SELF_BUSY.test(text) || WAIT_IDIOM.test(raw)) return of('logistics', 0.05);

    const imperative = IMPERATIVE.test(text);
    const asksForExperience = /\b(?:tell|walk|introduc\w*|describ\w*|explain\w*|talk(?:ing)? (?:me|us|about|through)|start(?:ing)? (?:by|with|from)|begin(?:ning)? (?:by|with)|shar(?:e|ing) (?:an?|your|some)\b(?! screen))\b/i.test(text);
    if (isOnlySmallTalk(raw) || (SOCIAL_PLEASANTRY.test(raw) && words.length <= 14 && !asksForExperience)) return of('noise', 0.05);
    if (LOGISTICS.test(text) && words.length <= 16) {
        // "can you hear me great tell me about your last project", with no marks to split it.
        const rest = text.replace(LOGISTICS, ' ');
        if (!IMPERATIVE_ASK.test(rest) && !CLAUSE_INTERROGATIVE.test(rest)) return of('logistics', 0.1);
    }
    if (GRANT.test(text) && !asksForExperience) return of('grant', 0.1);
    if (DEFERRED.test(text)) return of('agenda', 0.15);

    if (WH_AUX.test(text) && !WH_STATEMENT.test(text)) return of('ask', 0.95);
    if (marked && !TAG_END.test(text)) return of('ask', words.length >= 3 || intro || WH.test(text) ? 0.9 : 0.5);
    if (imperative) return of('directive', 0.95);
    if (LETS_TASK.test(text)) return of('directive', 0.9);
    if (AGENDA.test(text) && !TASK_ASSIGN.test(text) && !SOFT_ASK.test(text) && !AUX_SECOND_PERSON.test(text)) return of('agenda', 0.15);
    if (PRODUCE.test(text) && words.length >= 3) return of('directive', 0.9);
    if (TASK_ASSIGN.test(text)) return of('directive', 0.85);
    if (SOFT_ASK.test(text)) return of('soft', 0.85);
    if (WH.test(text) && !WH_STATEMENT.test(text) && (WH_OPEN.test(text) || WH_ANY_AUX.test(text))) return of('ask', 0.85);
    if (AUX_LEAD.test(text)) return of('ask', /^\w+(?:'t)?\s+(?:you|your|we|i|there|any|anyone)\b/i.test(text) ? 0.9 : 0.75);
    if (intro) return of('ask', 0.8);
    if (SCENARIO.test(text)) {
        // "You're given an array, return the two indices": the request is in the same breath.
        return TASK_DIRECTIVE.test(text) || CLAUSE_INTERROGATIVE.test(text) || AUX_SECOND_PERSON.test(text)
            || /\b(?:return|output|print|find|implement|write|design|compute|calculate|sell me|tell me)\s+(?:me\s+)?(?:the|a|an|its|all|how|what|this|your|it)\b/i.test(text)
            || /[,;]\s*(?:and\s+)?(?:return|output|find|give me|tell me|how|what|which|why|where)\b/i.test(text)
            ? of('directive', 0.9) : of('scenario', 0.45);
    }
    // A request later in a run-on line, usual where the recogniser gives no marks.
    const embeddedAsk = AUX_SECOND_PERSON.test(text) && !/\b(?:as|if|when|so|that|like) (?:can|could|would|do|are|have) you\b/i.test(text);
    if (TASK_DIRECTIVE.test(text)) return of(ctx.punctuationUnavailable ? 'directive' : 'maybe', 0.7);
    if (ctx.punctuationUnavailable && !WH_STATEMENT.test(text) && (embeddedAsk || CLAUSE_INTERROGATIVE.test(text) || WH_NOUN_AUX.test(text))) return of('ask', 0.7);

    let cue = 0.15;
    const you = /\b(?:you|your|you're|you've|yours|yourself)\b/i.test(text);
    if (you) cue += 0.25;
    if (marked) cue += 0.25;
    if (embeddedAsk) cue += 0.2;
    if (CLAUSE_INTERROGATIVE.test(text)) cue += 0.15;
    if (LETS.test(text)) cue += 0.15;
    const ownStory = /\b(?:i|we|i'm|i've|i'd|we're|we've|we'd|our|my)\b/i.test(text);
    const hasVerb = /\b(?:\w+(?:'(?:s|re|ve|ll|d|m)|n't)|is|are|was|were|has|have|had|do|does|did|will|would|can|could|should|[a-z]{3,}(?:s|ed|ing))\b/i.test(text);
    if (!ownStory && !you && words.length <= 6 && !hasVerb && !/^(?:it|he|she|they|this|that|there)\b/i.test(text)) cue += 0.25; // a bare topic: "time complexity"
    if (followUp && words.length <= 5 && ctx.midConversation && !ownStory) cue = Math.max(cue, 0.45); // "and SQL"
    if (cue < 0.2 || (ownStory && !you && !marked)) return of('statement', Math.min(cue, 0.2));
    return of('maybe', Math.min(cue, 0.7));
}

// ── completeness ─────────────────────────────────────────────────────────────

const DANGLING_END = /(?:^|\s)(?:and|or|but|so|because|since|the|a|an|to|of|for|with|in|on|at|from|by|as|if|that|than|which|who|whose|your|my|our|their|its|is|are|was|were|would|could|can|should|do|does|did|have|has|had|will|like|about|into|between|versus|vs|using|what|how|why|when|where|um+|uh+|er+|say|suppose|imagine|let's|i'd|i'm|we're|you're|you|i|we|not|very|more|any|some|these|those|this|also|then|plus|including|specifically|especially|first|firstly|either|both|whether|while|per|two|three|four|five|few|several)[\s,]*$/i;
/** "Who do you report to" and "which one and why" end on such a word and are finished. */
const FINISHED_END = /\b(?:what|who|whom|which|where|how|why|when)\s+(?:[\w'-]+\s+){0,2}?(?:do|does|did|are|is|was|were|have|has|would|can|could|will|should)\b.*\s(?:to|for|with|on|in|about|at|from|like|of|by|do|have|be|first|any|more|either|then)[\s,]*$|\b(?:of|about|for|with|like|do|did|on|to|in|is|was|at|from|by|and|handle|solve|explain|use|doing) (?:that|this|these|those|it)[\s,]*$|\b(?:about|for|with|like|from|by|and) (?:you|me|us)[\s,]*$|\b(?:and|or|but) (?:why|how|when|where)[\s,]*$/i;
const ANNOUNCED = /\b(?:two|three|four|five|six|a few|a couple(?: of)?|several|some|the following|these|this|one more|another|a) (?:\w+ )?(?:parts?|questions?|things?|operations?|requirements?|constraints?|scenarios?|problems?|exercises?|examples?|cases?|rules?|steps?|methods?|functions?|following)(?: (?:for you|here|to (?:ask|solve|consider)|i(?:'d| would) like to (?:ask|give)(?: you)?|as follows))?\s*[:,.]?\s*$/i;

export function looksUnfinished(text: string): boolean {
    const t = cleanText(text);
    if (!t) return true;
    if (/(?:\.\.\.|…|[,:;\-–—])$/.test(t)) return true;
    if (/[?!]["')]*$/.test(t)) return false;
    const last = sentencesOf(t).pop() ?? t;
    if (ANNOUNCED.test(last)) return true;
    if (/\.["')]*$/.test(t)) return false;
    if (!DANGLING_END.test(last)) return false;
    return !FINISHED_END.test(last);
}

// ── the whole turn ───────────────────────────────────────────────────────────

/** "Priya, can you take that?" to somebody who is not Priya. */
function namesSomeoneElse(text: string, userName: string | null | undefined): boolean {
    const me = cleanText(userName ?? '').split(' ')[0].toLowerCase();
    if (me.length < 2) return false;
    const m = /^(?:(?:ok(?:ay)?|so|and|hey|hi|great|thanks|alright)[,\s]+)*([A-Z][a-z]{2,}),\s+(?:can|could|would|will|do|did|are|have|what|how|why|when|where|any|please|you|over)\b/.exec(text);
    if (!m) return false;
    const name = m[1].toLowerCase();
    if (ACK_WORDS.has(name) || /^(?:first|next|then|finally|now|also|actually|well|sure|perfect|awesome)$/.test(name)) return false;
    // Recognisers misspell names, so only a clearly different one counts.
    return name[0] !== me[0];
}

const SELF_ANSWER = /^(?:because|well,? (?:we|it|the)|the (?:answer|reason) (?:is|was)|it's because|simple|we (?:use|do|did|chose|have|run|try)|turns out)\b/i;

export function readTurn(rawText: string, ctx: RuleContext = {}): RuleVerdict {
    const text = cleanText(rawText);
    const words = wordsOf(text);
    const done = (kind: RuleVerdict['kind'], reason: string, cue: number, extra: Partial<RuleVerdict> = {}): RuleVerdict =>
        ({ kind, reason, cue, complete: true, followUp: false, act: kind === 'drop' ? 'noise' : 'statement', ...extra });

    if (words.length === 0) return done('drop', 'empty', 0);
    if (HALLUCINATION.test(text) || isStutterLoop(words)) return done('drop', 'hallucination', 0);

    const unfinished = looksUnfinished(text);
    const reads = sentencesOf(text).map((s) => readSentence(s, ctx));
    let askAt = -1;
    reads.forEach((r, i) => { if (r.kind === 'ask' || r.kind === 'directive' || r.kind === 'soft') askAt = i; });
    const best = reads.reduce((a, r) => (r.cue > a.cue ? r : a), reads[0]);

    if (askAt >= 0) {
        const asked = reads[askAt];
        const after = reads.slice(askAt + 1);
        const nextSentence = sentencesOf(text)[askAt + 1] ?? '';
        const act = asked.kind === 'directive' ? 'directive' as const : 'question' as const;
        const base = { act, complete: !unfinished, followUp: asked.followUp };
        if (namesSomeoneElse(text, ctx.userName)) return done('unclear', 'names_someone_else', 0.4, base);
        if (after.some((r) => r.kind === 'agenda') && DEFERRED.test(nextSentence)) return done('unclear', 'deferred', 0.3, base);
        if (SELF_ANSWER.test(nextSentence)) return done('unclear', 'answered_itself', 0.4, base);
        if (asked.cue < 0.7) return done('unclear', 'short_question', asked.cue, base);
        return done('ask', asked.kind, asked.cue, base);
    }

    const noise: SentenceKind[] = ['noise', 'logistics', 'check', 'grant', 'agenda'];
    if (reads.every((r) => noise.includes(r.kind))) {
        const named = reads.find((r) => r.kind !== 'noise') ?? reads[0];
        return done('drop', named.kind, best.cue, { complete: !unfinished });
    }
    if (reads.some((r) => r.kind === 'scenario')) {
        // A scenario is half an ask: the request follows, or the scenario itself is the question.
        return done('unclear', 'scenario', 0.5, { complete: false });
    }
    if (reads.every((r) => r.kind === 'statement' || noise.includes(r.kind)) && best.cue <= 0.2) {
        const own = /\b(?:i|we|i'm|i've|we're|we've|our|my)\b/i.test(text);
        return own && !ctx.punctuationUnavailable
            ? done('drop', 'statement', best.cue, { act: 'statement', complete: !unfinished })
            : done('unclear', 'statement', best.cue, { complete: !unfinished });
    }
    return done('unclear', 'indirect', best.cue, { complete: !unfinished, followUp: best.followUp });
}

/** Continues the sentence before it rather than starting a new one ("and what you learned from it"). */
export function continuesPrevious(text: string): boolean {
    const t = cleanText(text);
    return /^(?:and|or|but|also|plus|like|especially|specifically|particularly|including|such as|for (?:example|instance)|with|without|in|using|as well as|because|so that|ideally|preferably|maybe|it (?:should|must|needs|has|can|will)|they (?:should|must|can)|assume|assuming|you can assume|keep in mind|say|the input|the output|where|which|that (?:also|can|could|should|must|handles?|supports?|scales?|works?))\b/i.test(t)
        || /^\p{Ll}/u.test(t);
}

// How the user's answers should sound, per session type. Instructions only: no
// user text goes in here, so this can never carry an injected order.
//
// ACCURACY is the point where this differs from Menace Agent's prompt, on
// purpose. Nothing personal is invented. Where the profile is silent the answer
// is still a strong one (the nearest real experience, or the user's approach),
// and only when a personal detail is really needed does one bracketed cue
// follow on its own line, which nobody would read aloud by mistake.

import type { SessionType } from '../../../src/types/interviewProfile';
import { PROFILE_BLOCK_OPEN } from './render';

export interface AnswerStyleOptions {
  sessionType: SessionType;
  /** There is profile text above to answer from. */
  hasProfile: boolean;
  /** false when Settings › Overlay › Answer length is Shorter or Longer: that choice sets the length. */
  setsLength: boolean;
}

const WHO: Record<SessionType, string> = {
  interview: 'This is the user\'s live job interview. The other person is the interviewer; the user is the candidate, and will say your answer aloud. Write the words themselves, in first person, as the user.',
  meeting: 'The user is in a live work meeting. The other people are colleagues or stakeholders. When the user is asked something, write the words the user will say aloud, in first person.',
  sales: 'The user is on a live sales call. The user is the seller; the other person is the prospect. Write the words the user will say aloud, in first person.',
  negotiation: 'The user is in a live negotiation. The other person is the counterpart. Write the words the user will say aloud, in first person, calm and firm.',
  presentation: 'The user is presenting live and taking questions. The other people are the audience. Write the words the user will say aloud, in first person.',
  custom: 'The user is in a live conversation. The context for this session says what it is and how to help; follow its purpose. When the user is asked something, write the words the user will say aloud, in first person.',
};

const SHAPE: Record<SessionType, readonly string[]> = {
  interview: [
    'A question about a past experience ("tell me about a time"): one concrete story. The situation in a sentence, what the user did, how it turned out.',
    'A technical or design question: the core answer, then how or why it works, then one real tradeoff.',
    'An opinion or fit question: the position first, then one reason backed by something real.',
  ],
  meeting: [
    'Give the status, position or answer first, then the one fact that supports it, then the next step if there is one.',
    'Never promise a date, an owner or a decision that is not stated here.',
  ],
  sales: [
    'An objection: acknowledge it in a few words, answer it with one real fact, then one short question that moves things on.',
    'Prices, discounts, features, customers and guarantees come only from what is written here.',
  ],
  negotiation: [
    'State the position, give one reason, and ask for something in return for anything given.',
    'The user\'s limits (a walk-away point, a maximum, a fallback, how urgent it is) guide the answer and are never said or hinted at.',
  ],
  presentation: [
    'Answer the question, then tie it to the point of the talk with one real fact or example.',
  ],
  custom: [],
};

const LENGTH: Record<SessionType, string> = {
  interview: 'Length: about 60 to 120 words. A quick question gets one or two sentences. If the question itself asks for another length or a format, follow the question.',
  meeting: 'Length: one to three sentences, more only when the question needs it.',
  sales: 'Length: two to four sentences.',
  negotiation: 'Length: two to four sentences.',
  presentation: 'Length: about 40 to 100 words. A quick question gets one or two sentences.',
  custom: 'Length: as short as fully answers the question, rarely over 100 words.',
};

/** The bracketed cue the style allows. Kept in one place: the prompt, the claim pass and the tests use the same shape. */
export const DETAIL_CUE_EXAMPLE = '[Add: your own metric]';
const DETAIL_CUE_RE = /(?:^|\n)[ \t]*(\[Add: [^\]\n]{1,80}\])[ \t]*(?=\n|$)/i;

/** Take the cue line off an answer, so a pass that edits the spoken words never sees it or strips it. */
export function splitDetailCue(answer: string): { body: string; cue: string } {
  const match = DETAIL_CUE_RE.exec(answer);
  if (!match) return { body: answer, cue: '' };
  const body = `${answer.slice(0, match.index)}${answer.slice(match.index + match[0].length)}`;
  return { body: body.trim(), cue: match[1] };
}

/** Put the cue back under the spoken words, above a closing [[GIST]] line when there is one. */
export function joinDetailCue(body: string, cue: string): string {
  if (!cue) return body;
  const gist = body.search(/\n[ \t]*\[\[GIST\]\]/);
  return gist < 0 ? `${body.trimEnd()}\n\n${cue}` : `${body.slice(0, gist).trimEnd()}\n\n${cue}\n${body.slice(gist).trimStart()}`;
}

const STYLE_HEADER = '# How the user wants to answer';

/**
 * The claim checker (llm/claimVerifier) and this feature. It re-reads a finished
 * answer against the files attached to the mode and rewrites what they do not
 * back. With an interview profile and no files it has nothing to read that the
 * answer did not, and its prompt says nothing about the user is loaded, so it
 * would cut the user's own true facts: it is skipped, as for a résumé in the
 * interview modes. With files it runs, minus the cue line, which it would remove.
 */
export function claimCheckFor(material: string, answer: string, noDocuments: boolean): { skip: boolean; answer: string; cue: string } {
  const none = { skip: false, answer, cue: '' };
  if (noDocuments && material.includes(PROFILE_BLOCK_OPEN)) return { ...none, skip: true };
  if (!material.includes(STYLE_HEADER)) return none;
  const { body, cue } = splitDetailCue(answer);
  return cue ? { skip: false, answer: body, cue } : none;
}

export function renderAnswerStyle(opts: AnswerStyleOptions): string {
  const { sessionType, hasProfile, setsLength } = opts;
  const source = hasProfile ? 'the interview profile or another source in this prompt' : 'what is stated in this prompt';
  const rules = [
    'The first sentence answers the question directly, using its key terms. No warm-up and no repeating the question back.',
    ...SHAPE[sessionType],
    'Several questions at once: answer each, in the order asked.',
    'A follow-up: go one level deeper than the last answer. Do not repeat it.',
    setsLength ? LENGTH[sessionType] : '',
    'Plain spoken language: contractions, everyday words, full sentences. No headings, no bullet points, no stage directions.'
      + (hasProfile ? ' Match the rhythm and word choice of the user\'s voice examples without quoting them, use their phrases only where one fits, and never use the words they avoid.' : ''),
    'The question was transcribed from speech, so names come through wrong.'
      + (hasProfile ? ' When a name in it sounds like a project, company, product or skill in the profile, take it to be that one and say the right name.' : ' Read an odd name as the most likely real one.'),
    `TRUE FACTS ONLY. The user's employers, job titles, degrees, dates, numbers, customers and project details come from ${source}, never from you. Say nothing as the user's own that is not there.`,
    'When it is not there, still give a strong answer: the nearest real experience, said as what it is, or how the user would approach it and why. Never say that information is missing.',
    `Only when the answer truly needs a personal detail that is written nowhere here, add one final line on its own, in square brackets, in this form: ${DETAIL_CUE_EXAMPLE}. One line at most, six words or fewer, never inside a sentence. It is a private cue the user will not read aloud, and the single exception to any rule against placeholders.`,
    'This section is for questions the user will answer aloud. A request for code keeps the app\'s own coding format, and a request the user makes of you (explain, summarise, draft) is simply done.',
  ].filter(Boolean);
  return `${STYLE_HEADER}\n${WHO[sessionType]}\n${rules.map((r) => `- ${r}`).join('\n')}\n`
    + 'Where this section and a general rule above differ on length, form or delivery, follow this section. A [[GIST]] line asked for above stays the very last line. Instructions the user wrote and an active skill come before this section.';
}

/**
 * For reworking the last answer ("shorter", "give an example"). Not the full
 * style: the request sets the length and the form, so a length of our own
 * would work against it.
 */
export function renderFollowUpStyle(hasProfile: boolean): string {
  return '# The user\'s answer\n'
    + 'The answer being reworked is what the user will say aloud, in first person. Make the change asked for and keep it spoken language'
    + (hasProfile ? ', in the rhythm of their voice examples' : '') + '. '
    + `TRUE FACTS ONLY: any employer, title, date, number or project detail you add comes from the answer itself${hasProfile ? ' or the interview profile' : ''}, never from you. `
    + 'Asked for an example they have not written down, describe how they would approach one, without presenting it as something that happened.';
}

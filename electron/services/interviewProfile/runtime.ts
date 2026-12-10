// The interview profile as every answer reads it: one in-memory copy, set on
// load and on save, so no answer waits for a disk.
//
// It lives on globalThis, not in a module variable, because
// scripts/build-electron.js inlines this file into every bundle separately: a
// module variable would be one private copy per bundle, and the answer code
// would never see what Settings saved (same arrangement as llm/answerLength).
//
// ── Where it applies ────────────────────────────────────────────────────────
//   answer      (automatic answers, Cmd+1, typed chat in the overlay,
//                Cmd+Shift+Enter): the profile and the answer style
//   read        (launcher chat, the live insights pass): the profile only;
//                the user is reading, not speaking
//   follow-up   (reworking the last answer): a short profile and a short style
//   clarify     (a question back to the interviewer): a short profile
// A coding answer gets neither: its format is the app's own coding contract.
//
// ── With a mode switched on (Pro) ───────────────────────────────────────────
// The mode wins. Precedence, strongest first:
//   1. the user's own instructions (Real-time prompt, skills typed or always on)
//   2. the mode's persona, length and documents
//   3. this profile
// So with any built-in mode other than General the profile rides as data and
// the answer style stays out. A custom mode built on General has no persona of
// its own, so it gets both, under its own instructions. A mode the user set to
// answer only from its files, or only from the transcript, gets nothing.

import type { InterviewProfile, SessionType } from '../../../src/types/interviewProfile';
import { renderAnswerStyle, renderFollowUpStyle } from './answerStyle';
import { getRegisteredAnswerLength } from '../../llm/answerLength';
import { indexProfile, profileSection, renderProfileText, type ProfileIndex } from './render';

const SLOT = Symbol.for('talkloom.interviewProfile');

interface Slot {
  /** null: never loaded, or wiped. Then every prompt is as it was without this feature. */
  index: ProfileIndex | null;
  /** Counts wipes and saves, so a save that was under way during a wipe does not bring the text back. */
  generation: number;
  budget: (() => number) | null;
  deleteSaved: (() => Promise<void>) | null;
}

const slot = (): Slot => ((globalThis as any)[SLOT] ??= { index: null, generation: 0, budget: null, deleteSaved: null } satisfies Slot);

/** The most profile text a cloud model is sent. */
export const DEFAULT_PROFILE_BUDGET = 24_000;
/** Follow-up and clarify prompts are short on purpose. */
export const COMPACT_PROFILE_BUDGET = 2_500;

/** The model the next answer goes to, as far as size goes (llm/modelCapabilities, plus whether Groq serves it). */
export interface ProfileBudgetModel { tier: string; maxContextTokens?: number; fast?: boolean }

/** Characters of profile per model size: at most about 6,000, 3,000, 2,000 and 750 tokens, and never over 15% of its window. */
export function profileBudgetFor(model: ProfileBudgetModel): number {
  const cap = model.tier === 'local-small' ? 3_000 : model.tier === 'local-large' ? 8_000 : model.fast ? 12_000 : DEFAULT_PROFILE_BUDGET;
  return model.maxContextTokens ? Math.min(cap, Math.floor(model.maxContextTokens * 0.15 * 4)) : cap;
}

export function registerInterviewProfileBudget(read: (() => number) | null): void { slot().budget = read; }
export function registerInterviewProfileDeletion(remove: (() => Promise<void>) | null): void { slot().deleteSaved = remove; }

export function currentProfileBudget(): number {
  try {
    const value = slot().budget?.();
    return typeof value === 'number' && value > 0 ? value : DEFAULT_PROFILE_BUDGET;
  } catch { return DEFAULT_PROFILE_BUDGET; }
}

export const profileGeneration = (): number => slot().generation;

/** Put a profile in memory. `ifGeneration`: only when nothing was wiped or saved since that reading. */
export function setActiveInterviewProfile(profile: InterviewProfile, ifGeneration?: number): boolean {
  const s = slot();
  if (ifGeneration !== undefined && s.generation !== ifGeneration) return false;
  s.index = indexProfile(profile);
  s.generation += 1;
  return true;
}

export const activeInterviewProfile = (): InterviewProfile | null => slot().index?.profile ?? null;

/** The profile in use names this. For an answer clean-up that could take the user's own project for a slip of the model. */
export function interviewProfileMentions(pattern: RegExp): boolean {
  const index = slot().index;
  return Boolean(index?.profile.enabled && index.sections.some((s) => pattern.test(s.full)));
}

/**
 * Forget the profile now (for an emergency erase). Answers go out without it
 * until the app restarts or Settings › Interview is opened again. The saved,
 * encrypted copy stays unless `deleteSaved` is true.
 */
export async function wipeInterviewProfileMemory(opts: { deleteSaved?: boolean } = {}): Promise<void> {
  const s = slot();
  s.index = null;
  s.generation += 1;
  if (opts.deleteSaved === true) await s.deleteSaved?.();
}

export interface InterviewProfileTurn {
  use: 'answer' | 'read' | 'follow-up' | 'clarify';
  question: string;
  /** The last lines of the conversation: helps pick parts for "and why that one?". */
  conversation?: string;
  coding?: boolean;
  /** The active mode's built-in template. Absent or 'general': no Pro mode in the way. */
  modeTemplate?: string | null;
  sourceContract?: { sourceAuthority: string; origin: string } | null;
  /** "Profile and history" may be sent to this provider (Settings › AI Providers › Privacy). */
  dataAllowed: boolean;
  /** A harder cap than the model's own budget. */
  maxChars?: number;
}

export interface InterviewProfileForTurn {
  sessionType: SessionType;
  /** Profile text, unfenced: for a caller with its own fence. '' when empty or withheld. */
  text: string;
  /** The same text as a prompt section, fenced as data. */
  data: string;
  /** The answer style section. '' where it does not apply. */
  style: string;
  /** The style carries the length target, so the app's own line must not. */
  styleSetsLength: boolean;
  /** There was profile text, and the privacy setting kept it on this device. */
  withheld: boolean;
  trimmed: boolean;
}

/** What this answer gets of the interview profile. null: nothing at all. Memory only, a millisecond or two. */
export function interviewProfileForTurn(turn: InterviewProfileTurn): InterviewProfileForTurn | null {
  const index = slot().index;
  if (!index || !index.profile.enabled || turn.coding) return null;
  const contract = turn.sourceContract;
  if (contract?.origin === 'user_selected' && (contract.sourceAuthority === 'reference_files_only' || contract.sourceAuthority === 'transcript_only')) return null;

  const { sessionType } = index.profile;
  const hasContent = index.sections.length > 0;
  const cap = Math.min(currentProfileBudget(), turn.maxChars ?? Infinity, turn.use === 'follow-up' || turn.use === 'clarify' ? COMPACT_PROFILE_BUDGET : Infinity);
  const rendered = hasContent && turn.dataAllowed && cap > 0
    ? renderProfileText(index, { question: turn.question, conversation: turn.conversation, maxChars: cap })
    : { text: '', trimmed: false };
  const styled = (turn.use === 'answer' || turn.use === 'follow-up') && (turn.modeTemplate ?? 'general') === 'general';
  // Shorter or Longer in Settings › Overlay is the user's choice of length: the app's own line then sets it.
  const styleSetsLength = styled && turn.use === 'answer' && getRegisteredAnswerLength() === 'smart';
  const hasProfile = Boolean(rendered.text);
  const style = !styled ? '' : turn.use === 'follow-up' ? renderFollowUpStyle(hasProfile) : renderAnswerStyle({ sessionType, hasProfile, setsLength: styleSetsLength });
  if (!hasProfile && !style) return null;
  return {
    sessionType, style, styleSetsLength,
    text: rendered.text,
    data: hasProfile ? profileSection(sessionType, rendered.text) : '',
    withheld: hasContent && !turn.dataAllowed,
    trimmed: rendered.trimmed,
  };
}

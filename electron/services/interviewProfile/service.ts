// What Settings › Interview can do with the profile: read it, change a part,
// import, delete. Each change is checked, saved, and only then put in memory
// for the answers, so what answers use is always what is on disk.
//
// No Electron imports: the IPC file beside it passes in the folder and the key
// store, and the tests pass in their own.

import {
  COMMUNICATION_KEYS, FACT_CATEGORIES, PROFILE_LIMITS, VOICE_KEYS, emptyInterviewProfile, emptyPersonalContext, isSessionType,
  type InterviewProfile, type InterviewProfileFailure, type InterviewProfileImportResult, type InterviewProfilePreview,
  type InterviewProfileResult, type InterviewProfileState, type PersonalContext,
} from '../../../src/types/interviewProfile';
import { countFacts, countVoice, exportPersonalContext, mergePersonalContext, parsePersonalContextText, readVoiceList } from './personalContext';
import { activeInterviewProfile, currentProfileBudget, interviewProfileForTurn, profileGeneration, setActiveInterviewProfile } from './runtime';
import type { InterviewProfileStore, LoadedProfile } from './store';

const fail = (error: string, details?: string[]): InterviewProfileFailure => ({ ok: false, error, ...(details?.length ? { details } : {}) });
const count = (n: number): string => n.toLocaleString('en-US');
const SAVE_FAILED = 'Could not save. Check that this computer has free disk space, then try again.';

class Refused extends Error {}

function checkedText(value: unknown, limit: number, label: string): string {
  if (typeof value !== 'string') throw new Refused(`${label} must be text.`);
  const text = value.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  if (text.length > limit) throw new Refused(`${label} is too long: ${count(text.length)} characters. The limit is ${count(limit)}.`);
  return text;
}

/** One change from Settings, applied to a copy. Throws Refused with a line the user can act on. */
function applyPatch(profile: InterviewProfile, patch: unknown): InterviewProfile {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Refused('That change could not be read.');
  const p = patch as Record<string, any>;
  const next: InterviewProfile = { ...profile, sessionContexts: { ...profile.sessionContexts }, personal: { ...profile.personal, voice: { ...profile.personal.voice } } };
  if (p.enabled !== undefined) {
    if (typeof p.enabled !== 'boolean') throw new Refused('That change could not be read.');
    next.enabled = p.enabled;
  }
  if (p.sessionType !== undefined) {
    if (!isSessionType(p.sessionType)) throw new Refused('Unknown session type.');
    next.sessionType = p.sessionType;
  }
  if (p.sessionContext !== undefined) {
    if (!isSessionType(p.sessionContext?.type)) throw new Refused('Unknown session type.');
    next.sessionContexts[p.sessionContext.type as keyof typeof next.sessionContexts] = checkedText(p.sessionContext.text, PROFILE_LIMITS.sessionContextChars, 'The session context');
  }
  if (p.resume !== undefined) next.resume = checkedText(p.resume, PROFILE_LIMITS.resumeChars, 'Your résumé');
  if (p.notes !== undefined) next.notes = checkedText(p.notes, PROFILE_LIMITS.notesChars, 'Your project notes');
  if (p.voice !== undefined) {
    if (!p.voice || typeof p.voice !== 'object') throw new Refused('That change could not be read.');
    for (const key of VOICE_KEYS) {
      if (p.voice[key] === undefined) continue;
      const warnings: string[] = [];
      next.personal.voice[key] = readVoiceList(p.voice[key], key, warnings);
      if (warnings.length) throw new Refused(warnings[0]);
    }
  }
  return next;
}

export class InterviewProfileService {
  private status: Pick<LoadedProfile, 'storage' | 'weakEncryption'> = { storage: 'ok', weakEncryption: false };
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: InterviewProfileStore) {}

  /** The current profile, read from disk only when it is not in memory (first start, or after a wipe). */
  get(): Promise<InterviewProfileResult> {
    return this.run(async () => { await this.ensureLoaded(); return this.state(); });
  }

  /** Read the file again: after a keychain was unlocked. */
  reload(): Promise<InterviewProfileResult> {
    return this.run(async () => { await this.load(); return this.state(); });
  }

  update(patch: unknown): Promise<InterviewProfileResult> {
    return this.change((profile) => applyPatch(profile, patch));
  }

  deleteFact(category: unknown, fact: unknown): Promise<InterviewProfileResult> {
    return this.change((profile) => {
      const personal: PersonalContext = { ...profile.personal, communication: { ...profile.personal.communication } };
      const without = (list: PersonalContext['identity']) => list.filter((f) => f.fact !== fact);
      if ((FACT_CATEGORIES as readonly unknown[]).includes(category)) {
        const key = category as (typeof FACT_CATEGORIES)[number];
        personal[key] = without(personal[key]);
      } else if (typeof category === 'string' && category.startsWith('communication.')) {
        const key = category.slice('communication.'.length) as (typeof COMMUNICATION_KEYS)[number];
        if (!COMMUNICATION_KEYS.includes(key)) throw new Refused('That detail was not found.');
        personal.communication[key] = without(personal.communication[key]);
      } else throw new Refused('That detail was not found.');
      return { ...profile, personal };
    });
  }

  /** Remove every detail and voice example; the résumé, notes and session texts stay. */
  clearFacts(): Promise<InterviewProfileResult> {
    return this.change((profile) => ({ ...profile, personal: emptyPersonalContext() }));
  }

  async importJson(text: unknown): Promise<InterviewProfileImportResult> {
    const read = parsePersonalContextText(text);
    if (!read.ok) return { state: fail(read.errors[0], [...read.errors.slice(1), ...read.warnings]), factCount: 0, voiceCount: 0, warnings: read.warnings };
    let warnings = read.warnings;
    const state = await this.change((profile) => {
      const merged = mergePersonalContext(profile.personal, read.context);
      warnings = [...read.warnings, ...merged.warnings];
      return { ...profile, personal: { ...merged.context, importedAt: new Date().toISOString() } };
    });
    return { state, factCount: countFacts(read.context), voiceCount: countVoice(read.context.voice), warnings };
  }

  async exportJson(): Promise<{ ok: true; json: string } | InterviewProfileFailure> {
    const state = await this.get();
    if (!state.ok) return state;
    const { personal } = state.profile;
    if (countFacts(personal) + countVoice(personal.voice) === 0) return fail('There are no details to export yet.');
    return { ok: true, json: exportPersonalContext(personal) };
  }

  deleteAll(): Promise<InterviewProfileResult> {
    return this.run(async () => {
      try { await this.store.deleteAll(); } catch { return fail('Could not delete the saved profile. Try again.'); }
      this.status = { ...this.status, storage: 'ok' };
      setActiveInterviewProfile(emptyInterviewProfile());
      return this.state();
    });
  }

  /** What an ordinary question would carry right now, word for word. */
  async preview(dataAllowed: boolean): Promise<InterviewProfilePreview | InterviewProfileFailure> {
    const state = await this.get();
    if (!state.ok) return state;
    const turn = interviewProfileForTurn({ use: 'answer', question: '', dataAllowed });
    const text = turn ? [turn.data, turn.style].filter(Boolean).join('\n\n') : '';
    return {
      ok: true, text, chars: text.length, budgetChars: currentProfileBudget(), trimmed: turn?.trimmed ?? false,
      withheld: !state.profile.enabled ? 'off' : turn?.withheld ? 'privacy' : null,
    };
  }

  private state(): InterviewProfileState {
    return { ok: true, profile: activeInterviewProfile() ?? emptyInterviewProfile(), ...this.status };
  }

  private async load(): Promise<InterviewProfile> {
    const generation = profileGeneration();
    const loaded = await this.store.load();
    this.status = { storage: loaded.storage, weakEncryption: loaded.weakEncryption };
    setActiveInterviewProfile(loaded.profile, generation);
    return loaded.profile;
  }

  private async ensureLoaded(): Promise<InterviewProfile> {
    return activeInterviewProfile() ?? this.load();
  }

  private change(edit: (profile: InterviewProfile) => InterviewProfile): Promise<InterviewProfileResult> {
    return this.run(async () => {
      const current = await this.ensureLoaded();
      let next: InterviewProfile;
      try { next = edit(current); } catch (error) {
        if (error instanceof Refused) return fail(error.message);
        throw error;
      }
      const generation = profileGeneration();
      try {
        const { weakEncryption } = await this.store.save(next);
        this.status = { storage: 'ok', weakEncryption };
      } catch (error) {
        console.warn(`[InterviewProfile] Save failed (${(error as NodeJS.ErrnoException)?.code ?? 'unknown'})`);
        return fail(SAVE_FAILED);
      }
      // Wiped while it was being written: saved, and not brought back into memory.
      setActiveInterviewProfile(next, generation);
      return { ok: true, profile: next, ...this.status };
    });
  }

  private run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

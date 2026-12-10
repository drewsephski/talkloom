// The interview profile: who the user is, the job, how they talk and how their
// answers should sound. Shared by the main process
// (electron/services/interviewProfile) and Settings › Interview. Types and
// plain constants only, so both sides can import it.

export const SESSION_TYPES = ['interview', 'meeting', 'sales', 'negotiation', 'presentation', 'custom'] as const;
export type SessionType = (typeof SESSION_TYPES)[number];
export const DEFAULT_SESSION_TYPE: SessionType = 'interview';

/** The portable file format Menace Agent exports ("Copy as JSON"). Kept as is so a user can move over, and back. */
export const PERSONAL_CONTEXT_SCHEMA = 'menace-personal-context/v1';

export const FACT_CATEGORIES = [
  'identity', 'background', 'skills', 'career', 'projects',
  'goals', 'interests', 'preferences', 'constraints', 'recurringContext',
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

export const COMMUNICATION_KEYS = ['tone', 'formatPreferences', 'avoid'] as const;
export type CommunicationKey = (typeof COMMUNICATION_KEYS)[number];

export const VOICE_KEYS = ['samples', 'phrases', 'avoidPhrases'] as const;
export type VoiceKey = (typeof VOICE_KEYS)[number];

export interface PersonalFact {
  fact: string;
  confidence: 'high' | 'medium';
  /** YYYY-MM-DD, or null. */
  lastKnown: string | null;
}

export interface VoiceProfile {
  samples: string[];
  phrases: string[];
  avoidPhrases: string[];
}

export type PersonalContext = {
  schema: typeof PERSONAL_CONTEXT_SCHEMA;
  generatedAt: string | null;
  source: string;
  importedAt?: string;
  communication: Record<CommunicationKey, PersonalFact[]>;
  voice: VoiceProfile;
} & Record<FactCategory, PersonalFact[]>;

export interface InterviewProfile {
  version: 1;
  /** "Use my interview profile". Off: answers are exactly as they were without this feature. */
  enabled: boolean;
  sessionType: SessionType;
  /** One saved text per session type: job description, company notes, talking points. */
  sessionContexts: Record<SessionType, string>;
  resume: string;
  notes: string;
  personal: PersonalContext;
}

export const PROFILE_LIMITS = {
  sessionContextChars: 40_000,
  resumeChars: 40_000,
  notesChars: 80_000,
  // Menace's own limits for a personal-context import.
  importChars: 200_000,
  factsTotal: 200,
  factsPerCategory: 50,
  factChars: 2_000,
  voiceSamples: 12,
  voiceSampleChars: 800,
  voicePhrases: 25,
  voicePhraseChars: 80,
} as const;

/** What Settings may change. Every field is optional; a field left out is kept. */
export interface InterviewProfilePatch {
  enabled?: boolean;
  sessionType?: SessionType;
  sessionContext?: { type: SessionType; text: string };
  resume?: string;
  notes?: string;
  voice?: Partial<VoiceProfile>;
}

/** 'ok': saved copy readable (or none yet). 'unreadable': a saved file exists that could not be opened; it is kept. */
export type InterviewProfileStorageStatus = 'ok' | 'unreadable';

export interface InterviewProfileState {
  ok: true;
  profile: InterviewProfile;
  storage: InterviewProfileStorageStatus;
  /** The operating system's key store is unavailable, so the app's own key is used. */
  weakEncryption: boolean;
}

export interface InterviewProfileFailure {
  ok: false;
  error: string;
  /** Further detail lines (an import's validation errors). */
  details?: string[];
}

export type InterviewProfileResult = InterviewProfileState | InterviewProfileFailure;

export interface InterviewProfileImportResult {
  state: InterviewProfileResult;
  factCount: number;
  voiceCount: number;
  warnings: string[];
}

export interface InterviewProfilePreview {
  ok: true;
  /** Exactly what is sent with a question, '' when nothing is. */
  text: string;
  chars: number;
  /** The most characters of profile the current AI model is sent. */
  budgetChars: number;
  /** The profile is larger than the budget: the parts that fit the question are picked. */
  trimmed: boolean;
  /** Why some or all of it is left out right now. */
  withheld: 'off' | 'privacy' | null;
}

/** A picked file's text. null: the user cancelled. */
export type InterviewProfileFile = { ok: true; name: string; text: string } | InterviewProfileFailure | null;

/** window.electronAPI.interviewProfile, answered by electron/services/interviewProfile/interviewProfileIpc.ts. */
export interface InterviewProfileApi {
  get(): Promise<InterviewProfileResult>;
  reload(): Promise<InterviewProfileResult>;
  update(patch: InterviewProfilePatch): Promise<InterviewProfileResult>;
  /** `category` is a FactCategory, or 'communication.' and a CommunicationKey. */
  deleteFact(category: string, fact: string): Promise<InterviewProfileResult>;
  clearFacts(): Promise<InterviewProfileResult>;
  deleteAll(): Promise<InterviewProfileResult>;
  importJson(text: string): Promise<InterviewProfileImportResult | InterviewProfileFailure>;
  exportJson(): Promise<{ ok: true; json: string } | InterviewProfileFailure>;
  /** The request to paste into another AI assistant, which answers with the JSON to import. */
  exportRequest(): Promise<string | InterviewProfileFailure>;
  preview(): Promise<InterviewProfilePreview | InterviewProfileFailure>;
  readFile(kind: 'document' | 'json'): Promise<InterviewProfileFile>;
}

export const emptyVoice = (): VoiceProfile => ({ samples: [], phrases: [], avoidPhrases: [] });

export function emptyPersonalContext(): PersonalContext {
  return {
    schema: PERSONAL_CONTEXT_SCHEMA,
    generatedAt: null,
    source: 'manual',
    identity: [], background: [], skills: [], career: [], projects: [],
    goals: [], interests: [], preferences: [], constraints: [], recurringContext: [],
    communication: { tone: [], formatPreferences: [], avoid: [] },
    voice: emptyVoice(),
  };
}

export function emptyInterviewProfile(): InterviewProfile {
  return {
    version: 1,
    enabled: true,
    sessionType: DEFAULT_SESSION_TYPE,
    sessionContexts: { interview: '', meeting: '', sales: '', negotiation: '', presentation: '', custom: '' },
    resume: '',
    notes: '',
    personal: emptyPersonalContext(),
  };
}

export const isSessionType = (value: unknown): value is SessionType =>
  typeof value === 'string' && (SESSION_TYPES as readonly string[]).includes(value);

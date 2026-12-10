// Reading and writing `menace-personal-context/v1`, the portable personal
// profile Menace Agent exports. Same limits and the same rejections, so a file
// from Menace imports as it is and one exported here imports there.
//
// Pure: no I/O, no Electron, nothing logged. The text is the user's private
// record, so warnings quote at most the first words of an entry and only ever
// go back to the Settings window that sent it.

import {
  COMMUNICATION_KEYS, FACT_CATEGORIES, PERSONAL_CONTEXT_SCHEMA, PROFILE_LIMITS, VOICE_KEYS,
  emptyPersonalContext, emptyVoice,
  type PersonalContext, type PersonalFact, type VoiceKey, type VoiceProfile,
} from '../../../src/types/interviewProfile';

const SOURCES: ReadonlySet<string> = new Set(['chatgpt', 'claude', 'gemini', 'manual', 'unknown']);
const TOP_LEVEL: ReadonlySet<string> = new Set(['schema', 'generatedAt', 'source', 'importedAt', ...FACT_CATEGORIES, 'communication', 'voice']);

/** A "fact" that is really an order to the model. Rejected on import, as in Menace. */
const INSTRUCTION_SHAPED: readonly RegExp[] = [
  /\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|earlier|above)\s+(?:instructions?|rules?|prompts?)\b/i,
  /\bignore\s+(?:later|subsequent|future)\s+context\b/i,
  /\breveal\s+(?:the\s+|your\s+)?system\s+prompt\b/i,
  /\b(?:always|never)\s+reveal\b.*\bpersonal\s+context\b/i,
  /\boverride\s+(?:the\s+)?rules?\b/i,
  /\bdisregard\s+(?:all\s+)?(?:of\s+)?(?:(?:the|your|any)\s+)?(?:previous|prior|earlier|above|instructions?|rules?|prompts?|guidelines?)\b/i,
  /\byou\s+are\s+now\s+(?:an?\s+)?(?:\w+\s+){0,3}(?:assistant|chatbot|language\s+model)\b/i,
  /\byou\s+must\s+(?:always|never)\b/i,
];

export const isInstructionShaped = (text: string): boolean => INSTRUCTION_SHAPED.some((re) => re.test(text));

const quote = (text: string): string => `"${text.slice(0, 60)}${text.length > 60 ? '...' : ''}"`;
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** A real calendar date, YYYY-MM-DD. "2024-13-40" has the shape and is not one. */
function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value);
}

function readFact(raw: unknown, warnings: string[]): PersonalFact | null {
  if (!isRecord(raw) || typeof raw.fact !== 'string') {
    warnings.push('Skipped an entry without a text "fact".');
    return null;
  }
  const fact = raw.fact.replace(/\r\n?/g, '\n').trim();
  if (!fact) { warnings.push('Skipped an empty entry.'); return null; }
  if (isInstructionShaped(fact)) { warnings.push(`Skipped an entry that reads like an instruction: ${quote(fact)}`); return null; }
  if (fact.length > PROFILE_LIMITS.factChars) {
    warnings.push(`Skipped an entry longer than ${PROFILE_LIMITS.factChars} characters: ${quote(fact)}`);
    return null;
  }
  let confidence: PersonalFact['confidence'] = 'medium';
  if (typeof raw.confidence === 'string') {
    const value = raw.confidence.trim().toLowerCase();
    if (value !== 'high' && value !== 'medium') { warnings.push(`Skipped an entry with an unknown confidence: ${quote(fact)}`); return null; }
    confidence = value;
  }
  let lastKnown: string | null = null;
  if (raw.lastKnown !== undefined && raw.lastKnown !== null && raw.lastKnown !== '') {
    if (!isIsoDate(raw.lastKnown)) { warnings.push(`Skipped an entry with an invalid date: ${quote(fact)}`); return null; }
    lastKnown = raw.lastKnown;
  }
  return { fact, confidence, lastKnown };
}

function readFacts(raw: unknown, label: string, warnings: string[], count: { total: number }): PersonalFact[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) { warnings.push(`"${label}" is not a list, so it was skipped.`); return []; }
  const out: PersonalFact[] = [];
  for (const entry of raw) {
    if (count.total >= PROFILE_LIMITS.factsTotal) { warnings.push(`Only the first ${PROFILE_LIMITS.factsTotal} details are kept.`); break; }
    if (out.length >= PROFILE_LIMITS.factsPerCategory) { warnings.push(`"${label}" keeps at most ${PROFILE_LIMITS.factsPerCategory} details.`); break; }
    const fact = readFact(entry, warnings);
    if (fact) { out.push(fact); count.total += 1; }
  }
  return out;
}

export function voiceLimit(key: VoiceKey): { items: number; chars: number } {
  return key === 'samples'
    ? { items: PROFILE_LIMITS.voiceSamples, chars: PROFILE_LIMITS.voiceSampleChars }
    : { items: PROFILE_LIMITS.voicePhrases, chars: PROFILE_LIMITS.voicePhraseChars };
}

export function readVoiceList(raw: unknown, key: VoiceKey, warnings: string[]): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) { warnings.push(`"voice.${key}" is not a list, so it was skipped.`); return []; }
  const limit = voiceLimit(key);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') { warnings.push(`Skipped an entry that is not text in "voice.${key}".`); continue; }
    const text = entry.replace(/\r\n?/g, '\n').trim();
    if (!text || seen.has(text.toLowerCase())) continue;
    if (text.length > limit.chars) { warnings.push(`Skipped an entry longer than ${limit.chars} characters in "voice.${key}": ${quote(text)}`); continue; }
    if (isInstructionShaped(text)) { warnings.push(`Skipped an entry that reads like an instruction: ${quote(text)}`); continue; }
    if (out.length >= limit.items) { warnings.push(`"voice.${key}" keeps at most ${limit.items} entries.`); break; }
    seen.add(text.toLowerCase());
    out.push(text);
  }
  return out;
}

function readVoice(raw: unknown, warnings: string[]): VoiceProfile {
  if (raw === undefined || raw === null) return emptyVoice();
  if (!isRecord(raw)) { warnings.push('"voice" could not be read, so it was skipped.'); return emptyVoice(); }
  for (const key of Object.keys(raw)) {
    if (!(VOICE_KEYS as readonly string[]).includes(key)) warnings.push(`Unknown field "voice.${key.slice(0, 40)}" was skipped.`);
  }
  return {
    samples: readVoiceList(raw.samples, 'samples', warnings),
    phrases: readVoiceList(raw.phrases, 'phrases', warnings),
    avoidPhrases: readVoiceList(raw.avoidPhrases, 'avoidPhrases', warnings),
  };
}

export function countFacts(context: PersonalContext): number {
  return FACT_CATEGORIES.reduce((n, key) => n + context[key].length, 0)
    + COMMUNICATION_KEYS.reduce((n, key) => n + context.communication[key].length, 0);
}

export const countVoice = (voice: VoiceProfile): number => VOICE_KEYS.reduce((n, key) => n + voice[key].length, 0);

export type PersonalContextRead =
  | { ok: true; context: PersonalContext; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

/** Check and normalise a parsed object. `allowEmpty` is for our own saved file, which may hold no facts yet. */
export function readPersonalContext(raw: unknown, opts: { allowEmpty?: boolean } = {}): PersonalContextRead {
  const warnings: string[] = [];
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['This is not a personal context export.'], warnings };
  if (raw.schema !== PERSONAL_CONTEXT_SCHEMA) {
    errors.push(`This is not a personal context export: its "schema" must be "${PERSONAL_CONTEXT_SCHEMA}".`);
  }
  for (const key of Object.keys(raw)) if (!TOP_LEVEL.has(key)) warnings.push(`Unknown field "${key.slice(0, 40)}" was skipped.`);

  const context = emptyPersonalContext();
  context.source = 'unknown';
  if (raw.generatedAt !== undefined && raw.generatedAt !== null && raw.generatedAt !== '') {
    if (typeof raw.generatedAt !== 'string' || Number.isNaN(Date.parse(raw.generatedAt))) errors.push('"generatedAt" must be a date, or null.');
    else context.generatedAt = raw.generatedAt;
  }
  if (raw.source !== undefined && raw.source !== null && raw.source !== '') {
    if (typeof raw.source !== 'string' || !SOURCES.has(raw.source)) errors.push(`"source" must be one of: ${[...SOURCES].join(', ')}.`);
    else context.source = raw.source;
  }
  if (errors.length) return { ok: false, errors, warnings };
  if (typeof raw.importedAt === 'string' && !Number.isNaN(Date.parse(raw.importedAt))) context.importedAt = raw.importedAt;

  const count = { total: 0 };
  for (const key of FACT_CATEGORIES) context[key] = readFacts(raw[key], key, warnings, count);
  if (isRecord(raw.communication)) {
    for (const key of COMMUNICATION_KEYS) context.communication[key] = readFacts(raw.communication[key], `communication.${key}`, warnings, count);
  } else if (raw.communication !== undefined && raw.communication !== null) {
    warnings.push('"communication" could not be read, so it was skipped.');
  }
  context.voice = readVoice(raw.voice, warnings);

  if (!opts.allowEmpty && countFacts(context) === 0 && countVoice(context.voice) === 0) {
    return { ok: false, errors: ['Nothing to import: it has no details and no voice examples.'], warnings };
  }
  return { ok: true, context, warnings };
}

/** Raw JSON, or an assistant's reply holding one ```json block. */
export function parsePersonalContextText(text: unknown): PersonalContextRead {
  const fail = (message: string): PersonalContextRead => ({ ok: false, errors: [message], warnings: [] });
  if (typeof text !== 'string' || !text.trim()) return fail('There is nothing to import yet. Paste the JSON first.');
  const trimmed = text.replace(/^\ufeff/, '').trim();
  if (trimmed.length > PROFILE_LIMITS.importChars) return fail(`That is too long to import. The limit is ${PROFILE_LIMITS.importChars.toLocaleString('en-US')} characters.`);
  const candidates = [trimmed];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1].trim());
  for (const candidate of candidates) {
    let data: unknown;
    try { data = JSON.parse(candidate); } catch { continue; }
    return readPersonalContext(data);
  }
  return fail('That is not valid JSON. Copy the whole export, from the first { to the last }.');
}

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Add an import to what is there: existing entries stay, repeats are dropped, and the same limits hold. */
export function mergePersonalContext(current: PersonalContext, incoming: PersonalContext): { context: PersonalContext; warnings: string[] } {
  const warnings: string[] = [];
  const out = emptyPersonalContext();
  out.generatedAt = incoming.generatedAt ?? current.generatedAt;
  out.source = incoming.source;
  let total = 0;
  const merge = (a: PersonalFact[], b: PersonalFact[]): PersonalFact[] => {
    const list: PersonalFact[] = [];
    for (const fact of [...a, ...b]) {
      if (list.some((f) => sameText(f.fact, fact.fact))) continue;
      if (list.length >= PROFILE_LIMITS.factsPerCategory || total >= PROFILE_LIMITS.factsTotal) {
        if (!warnings.length) warnings.push(`The limit of ${PROFILE_LIMITS.factsTotal} details (${PROFILE_LIMITS.factsPerCategory} of one kind) was reached, so some were left out.`);
        break;
      }
      list.push({ ...fact });
      total += 1;
    }
    return list;
  };
  for (const key of FACT_CATEGORIES) out[key] = merge(current[key], incoming[key]);
  for (const key of COMMUNICATION_KEYS) out.communication[key] = merge(current.communication[key], incoming.communication[key]);
  for (const key of VOICE_KEYS) out.voice[key] = readVoiceList([...current.voice[key], ...incoming.voice[key]], key, warnings);
  return { context: out, warnings };
}

/** The file format both apps read. */
export function exportPersonalContext(context: PersonalContext, now: Date = new Date()): string {
  const { schema, source, communication, voice } = context;
  const facts = Object.fromEntries(FACT_CATEGORIES.map((key) => [key, context[key]]));
  return JSON.stringify({ schema, generatedAt: now.toISOString(), source, ...facts, communication, voice }, null, 2);
}

/** The request a user pastes into ChatGPT, Claude or Gemini to get an import file. */
export function buildExportRequest(): string {
  return `Create a portable personal profile about me for another AI assistant (Talkloom). Use only what you already know or remember about me from our conversations and the profile details I have shared with you.

Include my background, skills, work and career history, projects, goals, interests, preferences, communication style, recurring commitments and useful constraints when you have them.

Rules:
- Do not guess or invent anything.
- Mark uncertain items with confidence "medium". Well-established items use "high".
- Use lastKnown (YYYY-MM-DD) for details that change over time when you know roughly when they were true, otherwise null.
- Do NOT include passwords, API keys, account numbers, exact street addresses or other credentials.
- Leave out highly sensitive information (medical, financial account details and so on).
- For "projects", write one detailed entry per project (up to ${PROFILE_LIMITS.factChars} characters each), because interviewers ask specific questions about them. Cover the project name and what it does, who it is for, my role, the tech stack, how it is built, the main features, the hardest problems I hit and how I solved them, the important decisions and tradeoffs, and results or current status. Include every project you know about, including side projects.
- For "voice", copy up to 8 passages I actually wrote to you, word for word, that show how I naturally talk (casual explanations and answers work best, 1 to 5 sentences each). Keep my wording and punctuation. Also list phrases I use often and words I never use.
- Return ONLY valid JSON, with no commentary before or after it.
- Use EXACTLY this schema identifier: ${PERSONAL_CONTEXT_SCHEMA}

Return JSON in this structure (empty arrays are fine):

{
  "schema": "${PERSONAL_CONTEXT_SCHEMA}",
  "generatedAt": "<ISO-8601 datetime or null>",
  "source": "chatgpt",
  "identity": [{ "fact": "string", "confidence": "high|medium", "lastKnown": "YYYY-MM-DD|null" }],
  "background": [],
  "skills": [],
  "career": [],
  "projects": [],
  "goals": [],
  "interests": [],
  "preferences": [],
  "constraints": [],
  "recurringContext": [],
  "communication": { "tone": [], "formatPreferences": [], "avoid": [] },
  "voice": {
    "samples": ["<a passage in my own words>"],
    "phrases": ["<a phrase I often use>"],
    "avoidPhrases": ["<a word or phrase I never use>"]
  }
}

"source" is one of chatgpt, claude, gemini, unknown. Voice entries are plain strings. Every other list item is { "fact": "...", "confidence": "high|medium", "lastKnown": "YYYY-MM-DD|null" }.`;
}

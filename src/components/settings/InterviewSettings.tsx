// Settings › Interview: who you are, what this conversation is about and how
// you talk, so live answers are about you and in your words. No Pro needed.
// Everything is kept by the main process (electron/services/interviewProfile),
// encrypted on this computer; this page reads it and sends changes back.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Briefcase, Check, Copy, Eye, FileText, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useT } from '../../i18n';
import {
  COMMUNICATION_KEYS, FACT_CATEGORIES, PROFILE_LIMITS, SESSION_TYPES, emptyInterviewProfile,
  type CommunicationKey, type FactCategory, type InterviewProfile, type InterviewProfileFailure, type InterviewProfilePatch,
  type InterviewProfilePreview, type InterviewProfileResult, type PersonalFact, type SessionType,
} from '../../types/interviewProfile';
import {
  Collapse, SETTINGS_BTN, SETTINGS_BTN_BASE, SETTINGS_CARD, SETTINGS_INPUT,
  SettingsMotionReady, SettingsNotice, SettingsRow, SettingsSectionHeading, SettingsSwitch,
  useMotionReadyAfter, useSettingsTones,
} from './SettingsRow';
import { DeleteButton, ErrorNotice, FAILED, ListEditor, SavedTextArea, profileApi } from './interview/parts';

const SESSIONS: Record<SessionType, { name: string; about: string; label: string; placeholder: string }> = {
  interview: {
    name: 'Interview',
    about: 'You are the candidate.',
    label: 'About this job',
    placeholder: 'Paste the job description, notes about the company and who you will speak to.',
  },
  meeting: {
    name: 'Meeting',
    about: 'A work call or catch-up.',
    label: 'About this meeting',
    placeholder: 'Paste the agenda, who will be there and what you want from it.',
  },
  sales: {
    name: 'Sales call',
    about: 'You are selling.',
    label: 'About this sale',
    placeholder: 'Paste what you sell, the price, who the customer is and answers to common objections.',
  },
  negotiation: {
    name: 'Negotiation',
    about: 'You want good terms.',
    label: 'About this negotiation',
    placeholder: 'Paste your goal, your limits and what the other side wants.',
  },
  presentation: {
    name: 'Presentation',
    about: 'You present, they ask.',
    label: 'About this presentation',
    placeholder: 'Paste your outline, key points and the questions you expect.',
  },
  custom: {
    name: 'Another conversation',
    about: 'Describe it yourself.',
    label: 'About this conversation',
    placeholder: 'Say what this conversation is, your part in it and how you want to answer.',
  },
};

const CATEGORY_NAMES: Record<FactCategory | CommunicationKey, string> = {
  identity: 'About you', background: 'Background', skills: 'Skills', career: 'Work history', projects: 'Projects',
  goals: 'Goals', interests: 'Interests', preferences: 'Preferences', constraints: 'Limits', recurringContext: 'Ongoing',
  tone: 'Tone', formatPreferences: 'Answer format', avoid: 'Avoid',
};

type FactGroup = { key: string; name: string; facts: PersonalFact[] };
const factGroups = ({ personal }: InterviewProfile): FactGroup[] => [
  ...FACT_CATEGORIES.map((key) => ({ key: key as string, name: CATEGORY_NAMES[key], facts: personal[key] })),
  ...COMMUNICATION_KEYS.map((key) => ({ key: `communication.${key}`, name: CATEGORY_NAMES[key], facts: personal.communication[key] })),
].filter((group) => group.facts.length > 0);

const CARD = `${SETTINGS_CARD} p-4`;

/** "Copied" for two seconds after a copy. */
function useCopied() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (text: string): Promise<boolean> => {
    try { await navigator.clipboard.writeText(text); } catch { return false; }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
    return true;
  };
  return { copied, copy };
}

type Apply = (work: Promise<InterviewProfileResult> | undefined) => Promise<InterviewProfileResult>;

/** Facts from Menace or another AI assistant: paste or pick a JSON file, then delete what is not wanted. */
const DetailsSection: React.FC<{ profile: InterviewProfile; apply: Apply }> = ({ profile, apply }) => {
  const t = useT();
  const tones = useSettingsTones();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<InterviewProfileFailure | null>(null);
  const [done, setDone] = useState<{ line: string; warnings: string[] } | null>(null);
  const request = useCopied();
  const exported = useCopied();
  const groups = factGroups(profile);
  const { voice } = profile.personal;
  const hasDetails = groups.length > 0 || voice.samples.length + voice.phrases.length + voice.avoidPhrases.length > 0;

  const add = async (json: string) => {
    setBusy(true);
    setDone(null);
    const read = await profileApi()?.importJson(json).catch(() => undefined);
    setBusy(false);
    if (!read || !('state' in read)) { setError(read ?? FAILED); return; }
    const result = await apply(Promise.resolve(read.state));
    setError(result.ok ? null : result);
    if (!result.ok) return;
    setText('');
    setOpen(false);
    setDone({
      line: t('Added {facts} details and {voice} voice examples.').replace('{facts}', String(read.factCount)).replace('{voice}', String(read.voiceCount)),
      warnings: read.warnings,
    });
  };
  const pick = async () => {
    const file = await profileApi()?.readFile('json').catch(() => FAILED);
    if (!file) return;
    if (file.ok) await add(file.text); else setError(file);
  };
  const copyRequest = async () => {
    const body = await profileApi()?.exportRequest().catch(() => undefined);
    if (typeof body !== 'string' || !(await request.copy(body))) setError(FAILED);
  };
  const copyJson = async () => {
    const out = await profileApi()?.exportJson().catch(() => undefined);
    if (!out?.ok) { setError(out ?? FAILED); return; }
    if (!(await exported.copy(out.json))) setError(FAILED);
  };

  return (
    <div>
      <SettingsSectionHeading
        title={t('Details about you')}
        subtitle={t('Coming from Menace? There, choose “Copy as JSON”, then paste it here. You can also ask another AI assistant what it knows about you.')}
      />
      <div className={CARD}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={SETTINGS_BTN} aria-expanded={open} onClick={() => setOpen((o) => !o)}><Plus size={13} /> {t('Paste details')}</button>
          <button type="button" className={SETTINGS_BTN} onClick={() => void pick()} disabled={busy}><FileText size={13} /> {t('Choose a file')}</button>
          <button type="button" className={SETTINGS_BTN} onClick={() => void copyRequest()}>
            {request.copied ? <Check size={13} /> : <Copy size={13} />} {request.copied ? t('Copied') : t('Copy question for another AI')}
          </button>
          {hasDetails ? (
            <button type="button" className={SETTINGS_BTN} onClick={() => void copyJson()}>
              {exported.copied ? <Check size={13} /> : <Copy size={13} />} {exported.copied ? t('Copied') : t('Copy as JSON')}
            </button>
          ) : null}
        </div>
        <Collapse open={open}>
          <div className="pt-3">
            <textarea
              value={text}
              rows={5}
              spellCheck={false}
              aria-label={t('Paste details')}
              placeholder={t('Paste the JSON here')}
              onChange={(event) => { setText(event.target.value); setError(null); }}
              className={`${SETTINGS_INPUT} resize-y font-mono leading-relaxed placeholder:font-sans placeholder:text-text-secondary`}
            />
            <div className="mt-2 flex justify-end">
              <button type="button" className={SETTINGS_BTN} onClick={() => void add(text)} disabled={busy || !text.trim()}>{t('Add')}</button>
            </div>
          </div>
        </Collapse>
        {error ? <ErrorNotice error={error.error} details={error.details} className="mt-3" /> : null}
        {done ? (
          <SettingsNotice tone={tones.ok} icon={<Check size={14} />} className="mt-3">
            <span role="status">{done.line}</span>
            {done.warnings.length ? <ul className="mt-1 list-disc pl-4">{done.warnings.slice(0, 5).map((line) => <li key={line}>{line}</li>)}</ul> : null}
          </SettingsNotice>
        ) : null}
        {groups.length ? (
          <div className="mt-4 max-h-80 space-y-4 overflow-y-auto pr-1">
            {groups.map((group) => (
              <section key={group.key} aria-label={t(group.name)}>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{t(group.name)}</h4>
                <ul>
                  {group.facts.map((fact) => (
                    <li key={fact.fact} className="flex items-start justify-between gap-3 border-b border-border-subtle py-2 last:border-b-0">
                      <span className="min-w-0 break-words text-xs leading-relaxed text-text-primary">{fact.fact}</span>
                      <DeleteButton label={fact.fact} onClick={() => void apply(profileApi()?.deleteFact(group.key, fact.fact)).then((r) => setError(r.ok ? null : r))} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** Exactly what goes to the AI with a question, read when asked for. `profile` refreshes it. */
const PreviewSection: React.FC<{ profile: InterviewProfile }> = ({ profile }) => {
  const t = useT();
  const tones = useSettingsTones();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<InterviewProfilePreview | InterviewProfileFailure | null>(null);
  useEffect(() => {
    if (!open) return;
    let current = true;
    void (profileApi()?.preview() ?? Promise.resolve(FAILED)).catch(() => FAILED).then((next) => { if (current) setPreview(next); });
    return () => { current = false; };
  }, [open, profile]);

  return (
    <div>
      <SettingsRow
        icon={<Eye size={20} />}
        title={t('What the AI sees')}
        description={t('The exact text added to each question. With a long profile, the parts that fit the question are picked.')}
        control={<button type="button" className={SETTINGS_BTN} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? t('Hide') : t('Show')}</button>}
      />
      <Collapse open={open && preview !== null}>
        <div className="px-4 pb-3">
          {preview && !preview.ok ? <ErrorNotice error={preview.error} /> : null}
          {preview?.ok && preview.withheld === 'off' ? <p className="text-xs text-text-secondary">{t('Nothing. Your interview profile is turned off.')}</p> : null}
          {preview?.ok && preview.withheld === 'privacy' ? (
            <SettingsNotice tone={tones.warn} icon={<AlertTriangle size={14} />} className="mb-2">
              {t('Your details are left out, because Profile history is not shared with AI providers. You can change that in AI Providers.')}
            </SettingsNotice>
          ) : null}
          {preview?.ok && preview.text ? (
            <>
              <pre tabIndex={0} className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-input p-3 font-mono text-[11px] leading-relaxed text-text-primary">{preview.text}</pre>
              <p className="mt-1 text-[11px] text-text-secondary tabular-nums">
                {t('{n} characters. Your current AI model gets up to {max} characters of your profile.')
                  .replace('{n}', preview.chars.toLocaleString()).replace('{max}', preview.budgetChars.toLocaleString())}
              </p>
            </>
          ) : null}
        </div>
      </Collapse>
    </div>
  );
};

export const InterviewSettings: React.FC = () => {
  const t = useT();
  const tones = useSettingsTones();
  const [state, setState] = useState<InterviewProfileResult | null>(null);
  const [error, setError] = useState<InterviewProfileFailure | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Raised to rebuild the text boxes after everything was deleted or read again.
  const [revision, setRevision] = useState(0);
  const ready = useMotionReadyAfter(state !== null);

  const read = useCallback(async (again: boolean) => {
    const api = profileApi();
    const next = await (again ? api?.reload() : api?.get())?.catch(() => FAILED) ?? FAILED;
    setState(next);
    setRevision((r) => r + 1);
  }, []);
  useEffect(() => { void read(false); }, [read]);

  const apply: Apply = useCallback(async (work) => {
    const result = await (work ?? Promise.resolve(FAILED)).catch(() => FAILED);
    if (result.ok) setState(result);
    return result;
  }, []);
  const update = useCallback((patch: InterviewProfilePatch) => apply(profileApi()?.update(patch)), [apply]);
  const change = (patch: InterviewProfilePatch) => void update(patch).then((r) => setError(r.ok ? null : r));

  if (!state) return <div className="space-y-6 animated fadeIn" aria-busy="true" />;
  if (!state.ok) {
    return (
      <div className="space-y-4 animated fadeIn">
        <SettingsSectionHeading title={t('Interview')} />
        <ErrorNotice error={state.error} details={state.details} />
        <button type="button" className={SETTINGS_BTN} onClick={() => void read(true)}><RefreshCw size={13} /> {t('Try again')}</button>
      </div>
    );
  }

  const { profile } = state;
  const session = SESSIONS[profile.sessionType];
  const { voice } = profile.personal;

  const deleteAll = async () => {
    setConfirming(false);
    const result = await apply(profileApi()?.deleteAll());
    setError(result.ok ? null : result);
    if (result.ok) setRevision((r) => r + 1);
  };

  return (
    <SettingsMotionReady.Provider value={ready}>
      <div className="space-y-6 animated fadeIn" data-settings-stagger>
        <div>
          <SettingsSectionHeading title={t('Interview')} subtitle={t('Tell Talkloom about you and this conversation. Its answers will use your real experience, in your words.')} />
          <SettingsRow
            icon={<Briefcase size={20} />}
            title={t('Use my interview profile')}
            description={t('When off, answers ignore everything on this page. Nothing is deleted.')}
            control={<SettingsSwitch checked={profile.enabled} onChange={() => change({ enabled: !profile.enabled })} label={t('Use my interview profile')} />}
          />
          {state.storage === 'unreadable' ? (
            <SettingsNotice tone={tones.warn} icon={<AlertTriangle size={14} />}>
              <span className="block">{t('Your saved profile could not be opened, so this page is empty. The old file is kept. Unlock your computer’s password store and try again, or start over here.')}</span>
              <button type="button" className={`${SETTINGS_BTN} mt-2`} onClick={() => void read(true)}><RefreshCw size={13} /> {t('Try again')}</button>
            </SettingsNotice>
          ) : null}
          {state.weakEncryption ? (
            <SettingsNotice tone={tones.warn} icon={<AlertTriangle size={14} />}>
              {t('This computer’s password store is not available, so your profile is saved with weaker protection.')}
            </SettingsNotice>
          ) : null}
          {error ? <ErrorNotice error={error.error} details={error.details} /> : null}
        </div>

        <div>
          <SettingsSectionHeading title={t('This conversation')} subtitle={t('Choose what it is. Each type keeps its own notes.')} />
          <div className={CARD}>
            <fieldset className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <legend className="sr-only">{t('This conversation')}</legend>
              {SESSION_TYPES.map((type) => {
                const on = profile.sessionType === type;
                return (
                  <label
                    key={type}
                    className={`relative cursor-pointer rounded-lg border px-3 py-2 transition-colors focus-within:ring-2 focus-within:ring-accent-primary ${on ? 'border-accent-primary bg-accent-primary/10' : 'border-border-subtle bg-bg-component hover:bg-bg-elevated'}`}
                  >
                    <input type="radio" name="interview-session-type" className="sr-only" checked={on} onChange={() => change({ sessionType: type })} />
                    <span className="block pr-5 text-xs font-semibold text-text-primary">{t(SESSIONS[type].name)}</span>
                    <span className="block text-[11px] text-text-secondary">{t(SESSIONS[type].about)}</span>
                    {on ? <Check size={13} className="absolute right-2.5 top-2.5 text-accent-primary" aria-hidden="true" /> : null}
                  </label>
                );
              })}
            </fieldset>
            <div className="mt-4">
              <SavedTextArea
                key={`context-${profile.sessionType}-${revision}`}
                label={t(session.label)}
                placeholder={t(session.placeholder)}
                value={profile.sessionContexts[profile.sessionType]}
                limit={PROFILE_LIMITS.sessionContextChars}
                fromFile="append"
                save={(text) => update({ sessionContext: { type: profile.sessionType, text } })}
              />
            </div>
          </div>
        </div>

        <div>
          <SettingsSectionHeading title={t('Your background')} subtitle={t('Answers only use experience you write here. Nothing is made up.')} />
          <div className={`${CARD} space-y-5`}>
            <SavedTextArea
              key={`resume-${revision}`}
              label={t('Résumé')}
              placeholder={t('Paste your résumé, or add it from a PDF, Word or text file.')}
              value={profile.resume}
              limit={PROFILE_LIMITS.resumeChars}
              rows={8}
              fromFile="replace"
              save={(resume) => update({ resume })}
            />
            <SavedTextArea
              key={`notes-${revision}`}
              label={t('Projects and stories')}
              hint={t('What you built, problems you solved, results with real numbers.')}
              placeholder={t('For each one: what was going on, what you did and how it turned out.')}
              value={profile.notes}
              limit={PROFILE_LIMITS.notesChars}
              rows={8}
              fromFile="append"
              save={(notes) => update({ notes })}
            />
          </div>
        </div>

        <DetailsSection profile={profile} apply={apply} />

        <div>
          <SettingsSectionHeading title={t('How you talk')} subtitle={t('Answers copy this style. They never repeat these examples as facts.')} />
          <div className={`${CARD} space-y-5`}>
            <ListEditor
              label={t('Examples of you talking')}
              hint={t('Paste a few answers the way you would really say them.')}
              placeholder={t('So, the way I usually handle that is…')}
              items={voice.samples}
              max={PROFILE_LIMITS.voiceSamples}
              maxChars={PROFILE_LIMITS.voiceSampleChars}
              long
              save={(samples) => update({ voice: { samples } })}
            />
            <ListEditor
              label={t('Words you like to use')}
              placeholder={t('to be honest')}
              items={voice.phrases}
              max={PROFILE_LIMITS.voicePhrases}
              maxChars={PROFILE_LIMITS.voicePhraseChars}
              save={(phrases) => update({ voice: { phrases } })}
            />
            <ListEditor
              label={t('Words to avoid')}
              placeholder={t('leverage')}
              items={voice.avoidPhrases}
              max={PROFILE_LIMITS.voicePhrases}
              maxChars={PROFILE_LIMITS.voicePhraseChars}
              save={(avoidPhrases) => update({ voice: { avoidPhrases } })}
            />
          </div>
        </div>

        <div>
          <SettingsSectionHeading title={t('Check and delete')} subtitle={t('Your profile is saved encrypted on this computer. It is only sent to the AI you chose, with your questions.')} />
          <PreviewSection profile={profile} />
          <SettingsRow
            icon={<Trash2 size={20} />}
            title={t('Delete everything')}
            description={t(confirming ? 'This deletes your résumé, notes, details and voice examples. You cannot undo it.' : 'Remove everything on this page from this computer.')}
            descriptionKey={confirming ? 'confirm' : 'idle'}
            control={confirming ? (
              <>
                <button type="button" autoFocus className={SETTINGS_BTN} onClick={() => setConfirming(false)}>{t('Cancel')}</button>
                <button type="button" className={`${SETTINGS_BTN_BASE} ${tones.danger}`} onClick={() => void deleteAll()}>{t('Delete everything')}</button>
              </>
            ) : (
              <button type="button" className={SETTINGS_BTN} onClick={() => setConfirming(true)} disabled={isEmpty(profile)}>{t('Delete')}</button>
            )}
          />
        </div>
      </div>
    </SettingsMotionReady.Provider>
  );
};

/** Nothing was ever entered: there is nothing to delete. */
function isEmpty(profile: InterviewProfile): boolean {
  const { enabled, sessionType } = profile;
  return JSON.stringify(profile) === JSON.stringify({ ...emptyInterviewProfile(), enabled, sessionType });
}

// The editors Settings › Interview is made of: a long text that saves itself,
// and a short list to add to and delete from.

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, FileText, Plus, X } from 'lucide-react';
import { useT } from '../../../i18n';
import type { InterviewProfileApi, InterviewProfileFailure, InterviewProfileResult } from '../../../types/interviewProfile';
import { SETTINGS_BTN, SETTINGS_INPUT, SettingsNotice, useSettingsTones } from '../SettingsRow';

export const profileApi = (): InterviewProfileApi | undefined => window.electronAPI?.interviewProfile;

export const FAILED: InterviewProfileFailure = { ok: false, error: 'Something went wrong. Try again.' };

const SAVE_DELAY_MS = 700;
const number = (n: number): string => n.toLocaleString();

export type SaveText = (text: string) => Promise<InterviewProfileResult>;

export const ErrorNotice: React.FC<{ error: string; details?: string[]; className?: string }> = ({ error, details, className = '' }) => {
  const t = useT();
  const tones = useSettingsTones();
  return (
    <SettingsNotice tone={tones.danger} icon={<AlertCircle size={14} />} alert shakeKey={error} className={className}>
      {t(error)}
      {details?.length ? <ul className="mt-1 list-disc pl-4">{details.slice(0, 5).map((line) => <li key={line}>{line}</li>)}</ul> : null}
    </SettingsNotice>
  );
};

/**
 * A text box that saves itself shortly after the last key, on leaving the box
 * and on leaving the page. Text over the limit is not saved, and says so.
 * `fromFile`: 'replace' puts a picked file's text in place of what is there
 * (with an Undo); 'append' adds it underneath.
 */
export const SavedTextArea: React.FC<{
  label: string;
  hint?: string;
  placeholder: string;
  value: string;
  limit: number;
  rows?: number;
  fromFile: 'replace' | 'append';
  save: SaveText;
}> = ({ label, hint, placeholder, value, limit, rows = 6, fromFile, save }) => {
  const t = useT();
  const id = useId();
  const tones = useSettingsTones();
  const [text, setText] = useState(value);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<InterviewProfileFailure | null>(null);
  const [replaced, setReplaced] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const draft = useRef(value);
  const saved = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  const saveRef = useRef(save);
  saveRef.current = save;
  const over = text.length - limit;

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const next = draft.current;
    if (next === saved.current || next.length > limit) return;
    const before = saved.current;
    saved.current = next;
    if (mounted.current) setStatus('saving');
    const result = await saveRef.current(next).catch(() => FAILED);
    if (!result.ok) saved.current = before;
    if (!mounted.current || draft.current !== next) return;
    setStatus(result.ok ? 'saved' : 'idle');
    setError(result.ok ? null : result);
  }, [limit]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void flush(); };
  }, [flush]);

  const edit = (next: string) => {
    draft.current = next;
    setText(next);
    setStatus('idle');
    setError(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const pickFile = async () => {
    setReading(true);
    const file = await profileApi()?.readFile('document').catch(() => FAILED);
    setReading(false);
    if (!file) return;
    if (!file.ok) { setError(file); return; }
    const before = draft.current;
    setReplaced(fromFile === 'replace' && before.trim() ? before : null);
    edit(fromFile === 'append' && before.trim() ? `${before.trimEnd()}\n\n${file.text}` : file.text);
    void flush();
  };

  return (
    <div>
      <div className="flex items-end justify-between gap-4 mb-2">
        <div className="min-w-0">
          <label htmlFor={id} className="settings-title text-text-primary block">{label}</label>
          {hint ? <p className="text-xs text-text-secondary mt-0.5">{hint}</p> : null}
        </div>
        <button type="button" className={SETTINGS_BTN} onClick={() => void pickFile()} disabled={reading}>
          <FileText size={13} /> {t('Add from a file')}
        </button>
      </div>
      <textarea
        id={id}
        value={text}
        rows={rows}
        placeholder={placeholder}
        aria-describedby={`${id}-count`}
        aria-invalid={over > 0}
        onChange={(event) => { setReplaced(null); edit(event.target.value); }}
        onBlur={() => void flush()}
        className={`${SETTINGS_INPUT} resize-y leading-relaxed placeholder:text-text-secondary`}
      />
      <div id={`${id}-count`} className="mt-1 flex items-center justify-between gap-3 text-[11px] text-text-secondary tabular-nums">
        <span className={over > 0 ? tones.text.danger : ''}>
          {over > 0
            ? t('{n} characters too long. Shorten it to save.').replace('{n}', number(over))
            : t('{n} of {max} characters').replace('{n}', number(text.length)).replace('{max}', number(limit))}
        </span>
        <span className="flex items-center gap-2">
          {replaced !== null ? (
            <button type="button" className="font-medium text-text-primary underline underline-offset-2" onClick={() => { const before = replaced; setReplaced(null); edit(before); void flush(); }}>
              {t('Undo')}
            </button>
          ) : null}
          <span role="status">{status === 'saving' ? t('Saving…') : status === 'saved' ? t('Saved') : ''}</span>
        </span>
      </div>
      {error ? <ErrorNotice error={error.error} details={error.details} className="mt-2" /> : null}
    </div>
  );
};

/** A list of short texts: type one, press Add, delete with the cross. Saved at once. */
export const ListEditor: React.FC<{
  label: string;
  hint?: string;
  placeholder: string;
  items: string[];
  max: number;
  maxChars: number;
  /** Whole sentences, each on its own line; otherwise small chips. */
  long?: boolean;
  save: (items: string[]) => Promise<InterviewProfileResult>;
}> = ({ label, hint, placeholder, items, max, maxChars, long, save }) => {
  const t = useT();
  const id = useId();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<InterviewProfileFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const full = items.length >= max;

  const apply = async (next: string[]): Promise<boolean> => {
    setBusy(true);
    const result = await save(next).catch(() => FAILED);
    setBusy(false);
    setError(result.ok ? null : result);
    return result.ok;
  };
  const add = async () => {
    const text = draft.trim();
    if (!text || busy || full) return;
    if (items.includes(text) || await apply([...items, text])) setDraft('');
  };
  const field = {
    id,
    value: draft,
    placeholder,
    maxLength: maxChars,
    disabled: full,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
  };

  return (
    <div>
      <label htmlFor={id} className="settings-title text-text-primary block">{label}</label>
      {hint ? <p className="text-xs text-text-secondary mt-0.5">{hint}</p> : null}
      <div className="mt-2 flex items-start gap-2">
        {long
          ? <textarea {...field} rows={2} className={`${SETTINGS_INPUT} resize-y leading-relaxed placeholder:text-text-secondary`} />
          : <input {...field} type="text" onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void add(); } }} className={`${SETTINGS_INPUT} placeholder:text-text-secondary`} />}
        <button type="button" className={SETTINGS_BTN} onClick={() => void add()} disabled={!draft.trim() || busy || full}>
          <Plus size={13} /> {t('Add')}
        </button>
      </div>
      {full ? <p className="mt-1 text-[11px] text-text-secondary">{t('That is the most you can add. Delete one to add another.')}</p> : null}
      {error ? <ErrorNotice error={error.error} details={error.details} className="mt-2" /> : null}
      {items.length ? (
        <ul className={long ? 'mt-2 space-y-1.5' : 'mt-2 flex flex-wrap gap-1.5'}>
          {items.map((item) => (
            <li
              key={item}
              className={`flex gap-2 rounded-lg border border-border-subtle bg-bg-settings-tile text-xs text-text-primary ${long ? 'items-start justify-between px-3 py-2' : 'items-center max-w-full pl-2.5 pr-1.5 py-1'}`}
            >
              <span className={`min-w-0 break-words ${long ? 'whitespace-pre-wrap leading-relaxed' : ''}`}>{item}</span>
              <DeleteButton label={item} disabled={busy} onClick={() => void apply(items.filter((other) => other !== item))} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export const DeleteButton: React.FC<{ label: string; disabled?: boolean; onClick: () => void }> = ({ label, disabled, onClick }) => {
  const t = useT();
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={t('Delete')}
      aria-label={`${t('Delete')}: ${label.slice(0, 60)}`}
      className="shrink-0 rounded-md p-1 text-text-secondary hover:text-text-primary hover:bg-bg-elevated transition-colors disabled:opacity-50"
    >
      <X size={13} />
    </button>
  );
};

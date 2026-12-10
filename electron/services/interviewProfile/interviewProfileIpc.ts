// IPC for Settings › Interview. Answers the launcher window only (Settings
// lives there): the profile is the user's résumé and private notes, and no
// other window needs to read it. Nothing here goes online.

import { app, BrowserWindow, dialog, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { AppState } from '../../main';
import { PROFILE_LIMITS, type InterviewProfileFailure } from '../../../src/types/interviewProfile';
import { getModelCapabilities } from '../../llm/modelCapabilities';
import { isScopeDenied, readProviderScopePolicy } from '../../context-intelligence/policies/provider-scope-policy';
import { nativePromptsBlocked } from '../stealthPromptGate';
import { buildExportRequest } from './personalContext';
import { DEFAULT_PROFILE_BUDGET, profileBudgetFor, registerInterviewProfileBudget, registerInterviewProfileDeletion } from './runtime';
import { InterviewProfileService } from './service';
import { InterviewProfileStore } from './store';

type SafeHandle = (channel: string, listener: (event: any, ...args: any[]) => Promise<any> | any) => void;

const DOCUMENT_EXTENSIONS = ['pdf', 'docx', 'txt', 'md'];
const fail = (error: string): InterviewProfileFailure => ({ ok: false, error });
const FORBIDDEN = fail('Not available here.');
const PICKER_BLOCKED = fail('Turn off Undetectable to choose a file. The file window would show in a screen share. You can paste the text instead.');

/** The size of the model answers go to now. Read per answer: two property reads and a name lookup. */
function modelBudget(): number {
  const helper = (globalThis as any).__nativelyGetLLMHelper?.();
  if (!helper) return DEFAULT_PROFILE_BUDGET;
  const model = String(helper.getCurrentModel?.() ?? '');
  const { isGroqModelId } = require('../../llm/groqModels') as typeof import('../../llm/groqModels');
  // LM Studio and the like: a local server whose window we cannot see.
  if (helper.getActiveCustomProvider?.()?.localOnly === true) return profileBudgetFor({ tier: 'local-large' });
  const { tier, maxContextTokens } = getModelCapabilities(model, helper.isUsingOllama?.() === true);
  return profileBudgetFor({ tier, maxContextTokens, fast: isGroqModelId(model) || helper.getGroqFastTextMode?.() === true });
}

export function registerInterviewProfileIpc(appState: AppState, safeHandle: SafeHandle): void {
  let service: InterviewProfileService | null = null;
  const profile = (): InterviewProfileService =>
    (service ??= new InterviewProfileService(new InterviewProfileStore({ dir: app.getPath('userData'), safeStorage })));

  registerInterviewProfileBudget(modelBudget);
  registerInterviewProfileDeletion(async () => { await profile().deleteAll(); });
  // Once, in the background: answers read the copy in memory.
  void app.whenReady().then(() => profile().get()).catch(() => undefined);

  // Named in full below, so a search for a channel finds its handler.
  const registerHandler = (channel: string, fn: (event: any, ...args: any[]) => unknown) => safeHandle(channel, async (event, ...args) => {
    const launcher = appState.getWindowHelper().getLauncherWindow();
    if (!launcher || launcher.isDestroyed() || launcher.webContents !== event?.sender) return FORBIDDEN;
    return fn(event, ...args);
  });

  registerHandler('interview-profile:get', () => profile().get());
  registerHandler('interview-profile:reload', () => profile().reload());
  registerHandler('interview-profile:update', (_event, patch: unknown) => profile().update(patch));
  registerHandler('interview-profile:delete-fact', (_event, category: unknown, fact: unknown) => profile().deleteFact(category, fact));
  registerHandler('interview-profile:clear-facts', () => profile().clearFacts());
  registerHandler('interview-profile:delete-all', () => profile().deleteAll());
  registerHandler('interview-profile:import-json', (_event, text: unknown) => profile().importJson(text));
  registerHandler('interview-profile:export-json', () => profile().exportJson());
  registerHandler('interview-profile:export-request', () => buildExportRequest());
  registerHandler('interview-profile:preview', () => {
    let allowed = false;
    try { allowed = !isScopeDenied('profile_history', readProviderScopePolicy()); } catch { /* unreadable: show it as withheld, which is what answers do */ }
    return profile().preview(allowed);
  });

  // A résumé, notes or job description from a file, as text for the field it
  // was opened from; or a personal-context JSON file. null: the user cancelled.
  registerHandler('interview-profile:read-file', async (event, kind: unknown) => {
    if (nativePromptsBlocked(() => appState.getUndetectable())) return PICKER_BLOCKED;
    const json = kind === 'json';
    const options = {
      properties: ['openFile' as const],
      filters: json ? [{ name: 'JSON', extensions: ['json', 'txt'] }] : [{ name: 'Documents', extensions: DOCUMENT_EXTENSIONS }],
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    const file = picked.canceled ? null : picked.filePaths[0];
    if (!file) return null;
    try {
      if (json) {
        // Characters are at most four bytes each; the importer checks the length itself.
        if ((await fs.promises.stat(file)).size > PROFILE_LIMITS.importChars * 4) return fail('That file is too large to be a personal context export.');
        return { ok: true, name: path.basename(file), text: await fs.promises.readFile(file, 'utf8') };
      }
      const { extractSafeDocumentText } = require('../SafeDocumentTextExtractor') as typeof import('../SafeDocumentTextExtractor');
      const { content } = await extractSafeDocumentText(file);
      const text = content.replace(/^\[Page \d+\]\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
      if (!text) return fail('No text was found in that file. If it is a scan, copy the text and paste it instead.');
      return { ok: true, name: path.basename(file), text };
    } catch {
      return fail('That file could not be read. Try another format, or paste the text instead.');
    }
  });
}

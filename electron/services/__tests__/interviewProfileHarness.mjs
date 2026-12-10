// Shared by the InterviewProfile answer-path tests: the COMPILED engine and IPC
// handlers with a stand-in Electron and a stand-in model that records the exact
// prompt it was sent. No network, no keys, a throwaway userData folder.
//
// Not a test file itself (no `.test.` in the name), so the runner skips it.
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const load = (relative) => require(path.join(ROOT, 'dist-electron/electron', relative));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'talkloom-interview-profile-'));
process.env.NATIVELY_TEST_USERDATA = userData;
process.env.NATIVELY_CONTEXT_INTELLIGENCE_V3 ??= '1';
process.on('exit', () => { try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* left in tmp */ } });

const noop = () => {};
export const handlers = new Map();
const overlayContents = { id: 7, isDestroyed: () => false, send: noop };
const launcherContents = { id: 8, isDestroyed: () => false, send: noop };
const overlayWindow = { isDestroyed: () => false, webContents: overlayContents };
const launcherWindow = { isDestroyed: () => false, webContents: launcherContents };
export const launcherEvent = { sender: launcherContents };

/** XOR, so a test can tell "encrypted" from "written as it is". */
const flip = (buffer) => Buffer.from(buffer.map((b) => b ^ 0x5a));
export const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => flip(Buffer.from(s, 'utf8')),
  decryptString: (b) => flip(Buffer.from(b)).toString('utf8'),
  getSelectedStorageBackend: () => 'basic_text',
};
/** What the next file window returns, and how many were opened. */
export const picker = { file: null, opened: 0 };
/** The Undetectable switch, as Settings sees it. */
export const stealth = { on: false };
const fakeElectron = {
  app: {
    getPath: () => userData, getAppPath: () => ROOT, isPackaged: false, getVersion: () => '0.0.0-test', getName: () => 'talkloom-test',
    on: noop, once: noop, off: noop, removeAllListeners: noop, whenReady: () => Promise.resolve(), isReady: () => true,
  },
  BrowserWindow: Object.assign(function BrowserWindow() {}, { getAllWindows: () => [overlayWindow, launcherWindow], fromWebContents: () => null }),
  ipcMain: {
    handle: (channel, fn) => handlers.set(channel, fn), handleOnce: (channel, fn) => handlers.set(channel, fn),
    on: noop, once: noop, off: noop, removeHandler: noop, removeListener: noop, removeAllListeners: noop, listenerCount: () => 0, emit: noop,
  },
  dialog: { showOpenDialog: async () => { picker.opened += 1; return picker.file ? { canceled: false, filePaths: [picker.file] } : { canceled: true, filePaths: [] }; } },
  desktopCapturer: {}, shell: {}, systemPreferences: {}, safeStorage: fakeSafeStorage,
  nativeTheme: { on: noop }, screen: { on: noop }, powerMonitor: { on: noop }, session: {}, globalShortcut: {}, Menu: {}, Tray: {}, clipboard: {},
};
const fakeNative = new Proxy({ getHardwareId: () => 'test-hwid' }, {
  get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : function nativeStub() {}),
});
const realLoad = Module._load;
Module._load = function patched(request, ...rest) {
  if (request === 'electron') return fakeElectron;
  if (/[\\/]native-module[\\/]index\.[^\\/]+\.node$/.test(request)) return fakeNative;
  return realLoad.call(this, request, ...rest);
};
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ error: 'no network in tests' }), text: async () => '' });

export const quiet = () => { for (const k of ['log', 'warn', 'info', 'debug']) console[k] = noop; };

/** A model that answers `reply` and records what it was sent. */
export function makeHelper(reply, captured) {
  const base = {
    setNegotiationCoachingHandler: noop, isUsingOllama: () => false, canUseLocalFallback: () => false,
    getCurrentModel: () => 'gemini-3.1-flash-lite', getCurrentModelId: () => 'gemini-3.1-flash-lite', getCurrentProvider: () => 'gemini',
    getPromptTier: () => 'cloud', getCapabilities: () => ({ contextWindow: 128000, supportsVision: true }),
    fitContextForCurrentModel: (x) => x, rememberAnswerCall: noop, getAiResponseLanguage: () => 'auto', getCodexSelectionAuthError: () => null,
    async *streamChat(message, _images, context, system) {
      captured.push({ user: String(message ?? ''), context: String(context ?? ''), system: String(system ?? '') });
      for (const part of reply.match(/[\s\S]{1,60}/g) || []) yield part;
    },
  };
  return new Proxy(base, { get: (t, k) => t[k], has: () => true });
}

export const whole = (call) => `${call?.system ?? ''}\n${call?.context ?? ''}\n${call?.user ?? ''}`;

const REPLY = 'I led the migration at Northwind Robotics, and it cut our deploy time from forty minutes to six. I started with the riskiest service, and the rest followed the same path.';

/** One automatic / Cmd+1 answer through the real engine. */
export async function askEngine({ question, reply = REPLY, run = (engine) => engine.runWhatShouldISay(question, 0.9, undefined, { skipCooldown: true }), transcript = [] }) {
  const { IntelligenceEngine } = load('IntelligenceEngine.js');
  const { SessionTracker } = load('SessionTracker.js');
  const captured = [];
  const session = new SessionTracker();
  const now = Date.now();
  transcript.forEach((line, i) => session.addTranscript({ speaker: line.speaker, text: line.text, timestamp: now - (transcript.length - i) * 4000, final: true }));
  if (question) session.addTranscript({ speaker: 'system', text: question, timestamp: now, final: true });
  const engine = new IntelligenceEngine(makeHelper(reply, captured), session);
  const emitted = {};
  for (const name of ['suggested_answer', 'refined_answer', 'clarify', 'manual_answer_result', 'error']) engine.on(name, (a) => { emitted[name] = a; });
  const returned = await run(engine, session);
  return { captured, returned, emitted, session };
}

let ipcReady = false;
const ipcState = { helper: null };
export function loadIpc() {
  if (ipcReady) return;
  ipcReady = true;
  const im = new Proxy({ getActiveDesign: () => null, getFormattedSpeech: () => '', getContextEpoch: () => null }, { get: (t, k) => (k in t ? t[k] : noop) });
  const appState = new Proxy({
    processingHelper: { getLLMHelper: () => ipcState.helper },
    getKnowledgeOrchestrator: () => null, getIntelligenceManager: () => im, getIsMeetingActive: () => false, getUndetectable: () => stealth.on,
    getWindowHelper: () => ({ getOverlayWindow: () => overlayWindow, getLauncherWindow: () => launcherWindow, getMainWindow: () => launcherWindow }),
    reconfigureSttProvider: async () => {}, withFormulaScreenshot: async (_dom, images) => images, formulaTextFor: (dom) => dom,
  }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : noop) });
  try { load('ipcHandlers.js').initializeIpcHandlers(appState); } catch { /* lifecycle wiring at the end, which the stand-in cannot satisfy */ }
}

/** The real LLMHelper on a custom provider whose network call is replaced: prompts are recorded after every outbound filter. */
export function realHelper(reply, captured) {
  const { LLMHelper } = load('LLMHelper.js');
  const helper = new LLMHelper(undefined, false);
  helper.customProvider = { id: 'spy-provider', name: 'spy', curlCommand: 'noop' };
  const record = (user, context, system) => captured.push({ user: String(user ?? ''), context: String(context ?? ''), system: String(system ?? '') });
  helper.streamWithCustom = async function* (message, context, _images, system) { record(message, context, system); yield reply; };
  helper.executeCustomProvider = async (_curl, _combined, system, message, context) => { record(message, context, system); return reply; };
  return helper;
}

/** One typed question through the real chat handler, from the overlay ('live') or the launcher ('chat'). */
export async function askTyped({ question, reply = REPLY, surface = 'live', options = {} }) {
  loadIpc();
  const captured = [];
  ipcState.helper = realHelper(reply, captured);
  const sent = [];
  const sender = { id: surface === 'live' ? 7 : 8, isDestroyed: () => false, send: (channel, data) => sent.push({ channel, data }) };
  await handlers.get('gemini-chat-stream')({ sender }, question, undefined, undefined, options);
  return { captured, sent, answer: sent.filter((e) => e.channel === 'gemini-stream-done').at(-1)?.data?.finalText ?? null };
}

/** One Direct Assist request through the real handler; returns the prompt its request builder made. */
export async function askDirectAssist({ question }) {
  loadIpc();
  const requests = [];
  const helper = makeHelper('', []);
  ipcState.helper = new Proxy({
    getDirectAssistSelection: () => ({ provider: 'gemini', model: 'gemini-3.1-flash-lite' }),
    getDirectAssistContextWindowTokens: () => 128000,
    async *streamDirectAssist(request) { requests.push(request); yield 'Done.'; },
  }, { get: (t, k) => (k in t ? t[k] : helper[k]) });
  const events = [];
  await handlers.get('set-direct-assist-enabled')({}, true);
  const sender = { id: 7, isDestroyed: () => false, send: (channel, data) => events.push({ channel, data }) };
  await handlers.get('direct-assist-stream')({ sender }, { requestId: `da-${Date.now()}`, source: 'typed', currentRequest: question });
  const until = Date.now() + 4000;
  while (!requests.length && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
  return { requests, events };
}

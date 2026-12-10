// Settings › Interview (2026-12-10): source-level wiring, no build needed. The
// tab is in the nav order, the nav and the panel; every channel the page calls
// exists in the preload and has a handler; and every string has a translation.
//
// The page itself has no platform branches. The file window and the key store
// behind it are covered in electron/services/__tests__/InterviewProfile*.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const PAGE = read('src/components/settings/InterviewSettings.tsx');
const PARTS = read('src/components/settings/interview/parts.tsx');

test('the tab sits right after General, with a nav button and a panel', () => {
  const src = read('src/components/SettingsOverlay.tsx');
  const order = src.match(/const SETTINGS_NAV_ORDER = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.equal(order.indexOf('interview'), order.indexOf('general') + 1);
  assert.match(src, /onClick=\{\(\) => setActiveTab\('interview'\)\}/);
  assert.match(src, /\{activeTab === 'interview' && <InterviewSettings \/>\}/);
});

test('the preload, the handlers and the typed API agree on every call', () => {
  const bridge = read('electron/preload.ts').match(/\n {2}interviewProfile: \{([\s\S]*?)\n {2}\},/)[1];
  const bridged = [...bridge.matchAll(/(\w+): \([^)]*\) => ipcRenderer\.invoke\('interview-profile:([\w-]+)'/g)];
  const handled = [...read('electron/services/interviewProfile/interviewProfileIpc.ts').matchAll(/registerHandler\('interview-profile:([\w-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(bridged.map((m) => m[2]).sort(), handled.sort());
  const typed = read('src/types/interviewProfile.ts').match(/interface InterviewProfileApi \{([\s\S]*?)\n\}/)[1];
  assert.deepEqual(bridged.map((m) => m[1]).sort(), [...typed.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1]).sort());
  assert.match(read('electron/ipcHandlers.ts'), /registerInterviewProfileIpc\(appState, safeHandle\)/);
});

/** Every string the page shows: t('…'), the session and category tables, and the two-way choices inside t(). */
function shownStrings() {
  const src = `${PAGE}\n${PARTS}`;
  const literal = /'((?:[^'\\]|\\.)+)'/g;
  const out = new Set();
  for (const [, s] of src.matchAll(/\bt\('((?:[^'\\]|\\.)+)'\)/g)) out.add(s);
  for (const [, s] of src.matchAll(/\bt\('((?:[^'\\]|\\.)+)'\)\s*\.replace/g)) out.add(s);
  for (const [, s] of src.matchAll(/\b(?:name|about|label|placeholder): '((?:[^'\\]|\\.)+)'/g)) out.add(s);
  for (const [, body] of src.matchAll(/\bt\(\w+ \? ([^)]*)\)/g)) for (const [, s] of body.matchAll(literal)) out.add(s);
  const names = PAGE.match(/CATEGORY_NAMES[^=]*= \{([\s\S]*?)\n\};/)[1];
  for (const [, s] of names.matchAll(literal)) out.add(s);
  out.add(PARTS.match(/FAILED[^=]*= \{ ok: false, error: '([^']+)' \}/)[1]);
  return out;
}

test('every string is translated into every language, and no row is left over', async () => {
  const table = await import(pathToFileURL(resolve(ROOT, 'src/i18n.interview.ts')).href);
  const shown = shownStrings();
  assert.ok(shown.size > 70, `${shown.size}`);
  const rows = new Set(table.INTERVIEW_EN);
  for (const row of rows) assert.ok(shown.has(row), `leftover row: ${row}`);
  const i18n = read('src/i18n.tsx');
  for (const lang of ['RU', 'ZH', 'JA', 'ES']) {
    assert.match(i18n, new RegExp(`\\.\\.\\.INTERVIEW_${lang},`));
    const words = table[`INTERVIEW_${lang}`];
    const generated = read(`src/i18n.${lang.toLowerCase()}.generated.ts`) + i18n + (lang === 'RU' ? read('src/i18n.ru.generated2.ts') : '');
    for (const s of shown) {
      assert.ok(words[s] || generated.includes(`'${s}':`) || generated.includes(`"${s}":`), `${lang} is missing: ${s}`);
      for (const hole of s.match(/\{\w+\}/g) ?? []) assert.ok(words[s].includes(hole), `${lang} drops ${hole}: ${s}`);
    }
  }
});

test('text that is not saved yet is saved on leaving the page, and text over the limit never is', () => {
  assert.match(PARTS, /return \(\) => \{ mounted\.current = false; void flush\(\); \};/);
  assert.match(PARTS, /next === saved\.current \|\| next\.length > limit\) return;/);
});

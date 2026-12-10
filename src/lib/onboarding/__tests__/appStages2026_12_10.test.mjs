// Talkloom never schedules a card that sells, promotes or reports to the
// original project. Permissions, the one card a user needs, stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STAGES, UPSTREAM_ONLY_STAGES, appStages } from '../stageCatalog.ts';

test('only permissions and the two invisible markers are scheduled', () => {
  assert.deepEqual(appStages().map((s) => s.id), ['permissions', 'profile_intelligence', 'modes_manager']);
});

test('every left-out id is a real stage, so a rename cannot let a card back in', () => {
  const ids = new Set(STAGES.map((s) => s.id));
  for (const id of UPSTREAM_ONLY_STAGES) assert.ok(ids.has(id), id);
});

test('the app starts the filtered list', () => {
  const app = fs.readFileSync(new URL('../../../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /orch\.start\(\[\.\.\.appStages\(\), QUIET_WINDOW_STAGE\]\)/);
});

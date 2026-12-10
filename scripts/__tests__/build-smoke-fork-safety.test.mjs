// Build Smoke invariants for this fork.
//
// The private premium source is not part of Talkloom. CI must build and test
// the public graph without it, and must not ask for a credential nobody has.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
const workflow = read('.github/workflows/build-smoke.yml');
const buildScript = read('scripts/build-electron.js');
const packageJson = JSON.parse(read('package.json'));

test('CI builds and tests the core scope, with no private source and no privileged trigger', () => {
  assert.doesNotMatch(workflow, /pull_request_target/);
  assert.doesNotMatch(workflow, /SUBMODULE_TOKEN|GH_APP_TOKEN|submodule update/);
  assert.match(workflow, /run: npm run build:electron:core-smoke/);
  assert.match(workflow, /run: npm run test:core-smoke/);
  assert.doesNotMatch(workflow, /smoke_scope/, 'no step may wait on a scope nothing selects');
  assert.match(workflow, /- macos-latest\s+- windows-latest/, 'both platforms stay covered');
});

test('private runtime imports stay unresolved only when the private folder is absent or the flag is set', () => {
  assert.equal(packageJson.scripts['build:electron'], 'node scripts/build-electron.js');
  assert.match(packageJson.scripts['build:electron:core-smoke'], /NATIVELY_CORE_SMOKE=1/);
  // This fork never has the private folder, so its absence must build the app
  // rather than fail it, and say so nowhere else: only a missing folder or the
  // explicit flag may leave those imports unresolved.
  assert.match(buildScript, /^const CORE_SMOKE = process\.env\.NATIVELY_CORE_SMOKE === '1' \|\| !PREMIUM_PRESENT;$/m);
  assert.match(buildScript, /^const PREMIUM_PRESENT = fs\.existsSync\(premiumDir\);$/m);
  assert.match(buildScript, /plugins: CORE_SMOKE \? \[coreSmokePremiumExternalPlugin\] : \[\]/);
  assert.match(buildScript, /filter: \/\^\(\?:\\\.\\\.\\\/\)\+premium/);
});

test('core type contracts do not import the private repository', () => {
  const intelligenceEngine = read('electron/IntelligenceEngine.ts');
  const resolver = read('electron/services/resolveCompanySearchProvider.ts');
  const contracts = read('electron/premium/contracts.ts');

  assert.doesNotMatch(intelligenceEngine, /import type .*premium\/electron/);
  assert.doesNotMatch(resolver, /import type .*premium\/electron/);
  assert.match(intelligenceEngine, /from '\.\/premium\/contracts'/);
  assert.match(resolver, /from '\.\.\/premium\/contracts'/);
  assert.match(contracts, /export interface PromptAssemblyResult/);
  assert.match(contracts, /export interface SearchProvider/);
});

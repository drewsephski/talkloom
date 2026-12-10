// The updater's rules for this fork's own releases (update/releasePolicy.ts).
// The "nothing published" cases go through electron-updater's real GitHub
// provider with a fake HTTP layer, so a change in its errors shows here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const { RELEASE_REPO, RELEASES_PAGE_URL, canInstallInPlace, isNothingPublished, namesSigningTeam } =
  require(path.join(root, 'dist-electron/electron/update/releasePolicy.js'));
const { GitHubProvider } = require('electron-updater/out/providers/GitHubProvider.js');
const { HttpError } = require('builder-util-runtime');
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

/** What checking the feed throws when GitHub answers `reply(path)`. */
async function checkError(reply, platform = 'darwin') {
  const provider = new GitHubProvider(
    { provider: 'github', ...RELEASE_REPO },
    { allowPrerelease: false, channel: 'latest', currentVersion: '3.3.1' },
    { platform, isUseMultipleRangeRequest: true, executor: { request: async (o) => reply(o.path) } },
  );
  return provider.getLatestVersion().then((v) => assert.fail(`found ${JSON.stringify(v)}`), (e) => e);
}
const http = (status) => { throw new HttpError(status, `HttpError: ${status}`); };
const feed = (entry) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">${entry}</feed>`;
const entry = `<entry><title>v4</title><link rel="alternate" href="https://github.com/${RELEASE_REPO.owner}/${RELEASE_REPO.repo}/releases/tag/v4.0.0"/><content>x</content></entry>`;

test('no release yet is "up to date" on macOS and Windows', async () => {
  for (const platform of ['darwin', 'win32']) {
    assert.ok(isNothingPublished(await checkError(() => http(404), platform)), `${platform}: the repository answers 404`);
    assert.ok(isNothingPublished(await checkError(() => feed(''), platform)), `${platform}: an empty release feed`);
    for (const status of [404, 406]) {
      const err = await checkError((p) => (p.endsWith('.atom') ? feed(entry) : http(status)), platform);
      assert.ok(isNothingPublished(err), `${platform}: a tag without a release (${status})`);
    }
    const page = await checkError((p) => (p.endsWith('.atom') ? feed(entry) : '<!DOCTYPE html><html></html>'), platform);
    assert.ok(isNothingPublished(page), `${platform}: a tag without a release (GitHub redirects to the releases page)`);
    const asked = [];
    const err = await checkError((p) => {
      asked.push(p);
      if (p.endsWith('.atom')) return feed(entry);
      if (p.endsWith('/latest')) return JSON.stringify({ tag_name: 'v4.0.0' });
      return http(404);
    }, platform);
    assert.match(asked.at(-1), platform === 'darwin' ? /latest-mac\.yml/ : /latest\.yml/);
    assert.ok(isNothingPublished(err), `${platform}: a release without this platform's file`);
  }
});

test('being offline or GitHub being down stays an error', async () => {
  const offline = () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  assert.equal(isNothingPublished(await checkError(offline)), false);
  assert.equal(isNothingPublished(await checkError((p) => (p.endsWith('.atom') ? feed(entry) : offline()))), false);
  assert.equal(isNothingPublished(await checkError((p) => (p.endsWith('.atom') ? feed(entry) : http(503)))), false);
  assert.equal(isNothingPublished(new Error('sha512 checksum mismatch')), false);
  assert.equal(isNothingPublished(undefined), false);
});

test('only a Developer ID build replaces itself on macOS; Windows always does', () => {
  const build = (platform, packaged, signed) => canInstallInPlace({ platform, packaged, developerIdSigned: () => signed });
  assert.equal(build('darwin', true, false), false, 'ad-hoc: release page');
  assert.equal(build('darwin', true, true), true);
  assert.equal(build('win32', true, false), true, 'the NSIS path is unchanged');
  assert.equal(build('darwin', false, true), false);
  assert.equal(build('win32', false, true), false);
  canInstallInPlace({ platform: 'win32', packaged: true, developerIdSigned: () => assert.fail('no codesign on Windows') });
});

test('an ad-hoc signature is not taken for a Developer ID one', () => {
  assert.equal(namesSigningTeam('Executable=/Applications/X.app/Contents/MacOS/X\nSignature=adhoc\nTeamIdentifier=not set\n'), false);
  assert.equal(namesSigningTeam('Authority=Developer ID Application\nTeamIdentifier=ABCDE12345\n'), true);
  assert.equal(namesSigningTeam(''), false, 'not signed at all, or codesign failed');
  // package.json carries the flag at its root, so the flag alone proves nothing.
  const at = main.indexOf('function isSignedBuild()');
  assert.match(main.slice(at, at + 1100), /namesSigningTeam\(/);
});

test('main opens our release page instead of downloading what it cannot install', () => {
  assert.equal(RELEASES_PAGE_URL, 'https://github.com/drewsephski/talkloom/releases/latest');
  const download = main.slice(main.indexOf('public async downloadUpdate()'), main.indexOf('autoUpdater.downloadUpdate()'));
  assert.match(download, /if \(!canAutoInstall\(\)\) \{[\s\S]*openExternal\(RELEASES_PAGE_URL\)[\s\S]*return/);
  assert.doesNotMatch(main, /natively-cluely-ai-assistant\/releases/);
});

test('a newer version is the only one offered, by both checks', () => {
  assert.equal((main.match(/AppState\.isRealUpgrade\(currentVersion, (remoteVersion|latestVersion|downloadedVersion)\)/g) || []).length, 3);
});

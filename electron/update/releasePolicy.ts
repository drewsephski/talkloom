// Where Talkloom's own releases live, and the updater's rules around them.
// Pure (no electron import), so both platforms are tested on either one
// (releasePolicy.test.mjs).

/** The one place the main process names the release repository. */
export const RELEASE_REPO = { owner: 'drewsephski', repo: 'talkloom' } as const;

export const RELEASES_PAGE_URL = `https://github.com/${RELEASE_REPO.owner}/${RELEASE_REPO.repo}/releases/latest`;

/**
 * Did a CHECK fail only because there is nothing to find: no release yet, a
 * repository that answers 404, or a release without this platform's latest*.yml?
 * That is "up to date", not an error. For a bare tag without a release GitHub
 * answers 404, 406 or the plain releases page, which is not the JSON asked for.
 * A network failure stays an error.
 */
export function isNothingPublished(err: unknown): boolean {
  const { code, statusCode, message } = (err ?? {}) as { code?: string; statusCode?: number; message?: string };
  if (code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' || code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') return true;
  if (statusCode === 404) return true;
  const text = String(message ?? '');
  if (/No published versions on GitHub/.test(text)) return true;
  // electron-updater wraps the answer for /releases/latest in the message only.
  return /Unable to find latest version on GitHub/.test(text) && /HttpError: 40[46]\b|SyntaxError/.test(text);
}

/**
 * Can this build replace itself? Squirrel.Mac refuses an app without a real
 * Developer ID signature, so an ad-hoc signed macOS build is sent to the
 * release page instead. Windows and Linux installers need no signature.
 */
export function canInstallInPlace(build: { platform: NodeJS.Platform; packaged: boolean; developerIdSigned: () => boolean }): boolean {
  if (!build.packaged) return false;
  return build.platform === 'darwin' ? build.developerIdSigned() : true;
}

/** `codesign -dv` names a team only for a certificate; ad-hoc prints "not set". */
export function namesSigningTeam(codesignOutput: string): boolean {
  const team = /^TeamIdentifier=(.+)$/m.exec(codesignOutput)?.[1]?.trim();
  return !!team && team !== 'not set';
}

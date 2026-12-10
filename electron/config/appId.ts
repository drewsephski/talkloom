/**
 * The app's identifier: CFBundleIdentifier on macOS, the installer shortcut's
 * AppUserModelID on Windows. Must equal package.json build.appId
 * (windowsTaskbarPolicy.test.mjs checks it).
 */
export const APP_ID = 'com.talkloom.app';

/**
 * The identifier of earlier builds, inherited from Natively. It is the name of
 * an Apple system daemon, so it is never used again: only what those builds
 * left behind under it is cleaned up.
 */
export const PREVIOUS_APP_ID = 'com.apple.corespeechd';

// The speech provider of an install whose user has not chosen one.
//
// It used to be 'none', so a fresh install listened to a whole call and wrote
// down nothing. The default is now a transcriber that runs on this computer and
// needs no key:
//
//   macOS 26+, helper present, language Apple knows  -> Apple Speech
//   everything else (older macOS, Windows, Linux)    -> a local model
//
// A saved choice never reaches this file, 'none' included: CredentialsManager
// only asks when nothing is stored. Nothing here is written to the credentials,
// so a Mac that moves to macOS 26 moves to Apple Speech by itself.

import fs from 'node:fs';
import os from 'node:os';
import { app } from 'electron';
import { RECOGNITION_LANGUAGES } from '../config/languages';

export type DefaultSttProvider = 'apple-speech' | 'local-whisper';

/** Darwin 25 = macOS 26, the first with SpeechAnalyzer (same gate as AppleSpeechSTT.start). */
const MIN_DARWIN_MAJOR = 25;

export interface DefaultSttEnv {
  platform: NodeJS.Platform;
  /** os.release(): the Darwin version on macOS. */
  osRelease: string;
  /** The compiled helper is on disk (packaged: in the .app; development: after `npm run build:apple-speech`). */
  appleHelperPresent: boolean;
  /**
   * What the helper itself answered (`--locales`), or null before it was asked.
   * An Intel Mac on macOS 26 has the OS and the helper but not the hardware.
   */
  appleProbe: { available: boolean; supported: string[] } | null;
  /** BCP-47 language to transcribe. */
  locale: string;
}

const languageOf = (bcp47: string) => bcp47.toLowerCase().split(/[-_]/)[0];

export function resolveDefaultSttProvider(env: DefaultSttEnv): DefaultSttProvider {
  if (env.platform !== 'darwin') return 'local-whisper';
  if (!(Number(env.osRelease.split('.')[0]) >= MIN_DARWIN_MAJOR) || !env.appleHelperPresent) return 'local-whisper';
  const probe = env.appleProbe;
  if (probe) {
    if (!probe.available) return 'local-whisper';
    // Apple resolves a region it does not list to one it does (en-PH -> en-US),
    // so only a language it has no region of at all rules it out.
    if (probe.supported.length && !probe.supported.some((l) => languageOf(l) === languageOf(env.locale))) return 'local-whisper';
  }
  return 'apple-speech';
}

/**
 * The local model for an install that has not picked one, by what it must hear
 * and what the computer can carry. Moonshine closes a sentence fastest (M4:
 * 466-700 ms from the end of speech) but is English-only; Whisper Base hears
 * the rest.
 */
export function defaultLocalModel(env: { platform: NodeJS.Platform; arch: string; totalRamGb: number; locale: string }): string {
  if (languageOf(env.locale) !== 'en') return env.totalRamGb >= 8 ? 'Xenova/whisper-base' : 'Xenova/whisper-tiny';
  const light = env.platform === 'darwin' ? env.arch !== 'arm64' : env.platform === 'win32' && env.totalRamGb < 16;
  return light ? 'onnx-community/moonshine-tiny-ONNX' : 'onnx-community/moonshine-base-ONNX';
}

/** The language a Settings key asks for; 'auto' is the computer's own. */
export function wantedSttLocale(languageKey: string, appLocale: string): string {
  if (languageKey === 'auto') return appLocale || 'en-US';
  const direct = RECOGNITION_LANGUAGES[languageKey]?.bcp47;
  if (direct && direct !== 'auto') return direct;
  return languageKey.toLowerCase() === 'english' ? 'en-US' : appLocale || 'en-US';
}

// ── This computer ────────────────────────────────────────────────────────────
// On globalThis, not in a module variable: every bundle of the Electron build
// has its own copy of this module (see LocalModelDownloadService).
const holder = globalThis as unknown as { __talkloomAppleSpeechProbe__?: DefaultSttEnv['appleProbe'] };

export function noteAppleSpeechProbe(probe: DefaultSttEnv['appleProbe']): void {
  holder.__talkloomAppleSpeechProbe__ = probe;
}

export function currentAppLocale(): string {
  try { return app.getLocale() || 'en-US'; } catch { return 'en-US'; }
}

export function defaultSttProviderHere(languageKey: string): DefaultSttProvider {
  let appleHelperPresent = false;
  if (process.platform === 'darwin') {
    try {
      const { appleSpeechExecutablePath } = require('./AppleSpeechSTT') as typeof import('./AppleSpeechSTT');
      appleHelperPresent = fs.existsSync(appleSpeechExecutablePath());
    } catch { /* no app paths here: the local model */ }
  }
  return resolveDefaultSttProvider({
    platform: process.platform,
    osRelease: os.release(),
    appleHelperPresent,
    appleProbe: holder.__talkloomAppleSpeechProbe__ ?? null,
    locale: wantedSttLocale(languageKey, currentAppLocale()),
  });
}

export interface PrepareDefaultSttDeps {
  /** CredentialsManager.isSttProviderChosen: a chosen provider is left alone. */
  chosen: boolean;
  languageKey: string;
  /** The provider in use now (re-read: the probe can change it). */
  provider: () => DefaultSttProvider | string;
  readLocales: () => Promise<{ available: boolean; supported: string[]; installed: string[] }>;
  installLocale: (bcp47: string) => Promise<{ ok: boolean; error?: string }>;
  localModelChosen: boolean;
  saveLocalModel: (id: string) => void;
  locale?: string;
  machine?: { platform: NodeJS.Platform; arch: string; totalRamGb: number };
  note?: (probe: DefaultSttEnv['appleProbe']) => void;
  log?: (line: string) => void;
}

/**
 * Once per launch, off the launch path: ask the Apple helper whether this Mac
 * can really run it, fetch the language before the first meeting needs it, or
 * name the local model the preload that follows will download. Returns the
 * provider that stands. Never throws, never waits for a download.
 */
export async function prepareDefaultStt(deps: PrepareDefaultSttDeps): Promise<string> {
  const log = deps.log ?? (() => undefined);
  if (deps.chosen) return deps.provider();
  if (deps.provider() === 'apple-speech') {
    const probe = await deps.readLocales().catch(() => ({ available: false, supported: [] as string[], installed: [] as string[] }));
    (deps.note ?? noteAppleSpeechProbe)({ available: probe.available, supported: probe.supported });
    if (deps.provider() === 'apple-speech') {
      const locale = deps.locale ?? wantedSttLocale(deps.languageKey, currentAppLocale());
      const installed = probe.installed.some((l) => l.toLowerCase() === locale.toLowerCase().replace('_', '-'));
      if (!installed) {
        log(`[DefaultSTT] fetching the Apple speech model for ${locale}`);
        void deps.installLocale(locale).then(
          (r) => log(`[DefaultSTT] Apple speech model for ${locale}: ${r.ok ? 'ready' : r.error ?? 'not installed'}`),
          () => undefined, // the meeting start asks again and says so on screen
        );
      }
    } else {
      log('[DefaultSTT] Apple Speech cannot run here: using a local model');
    }
  }
  if (deps.provider() === 'local-whisper' && !deps.localModelChosen) {
    const id = defaultLocalModel({
      ...(deps.machine ?? { platform: process.platform, arch: process.arch, totalRamGb: Math.round(os.totalmem() / 1024 ** 3) }),
      locale: deps.locale ?? wantedSttLocale(deps.languageKey, currentAppLocale()),
    });
    deps.saveLocalModel(id);
    log(`[DefaultSTT] local model: ${id}`);
  }
  return deps.provider();
}

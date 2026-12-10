// The interview profile on disk: one encrypted file in userData.
//
// Encrypted with Electron's safeStorage (Keychain on macOS, DPAPI on Windows).
// When the key store is unavailable or refuses, the app's own key is used, the
// same fallback and the same limits CredentialsManager has for API keys
// (credentialFallbackCrypto says what that is worth), so a résumé does not
// vanish on the next start. The file's first bytes say which of the two it is.
//
// What this must never do: lose data quietly. A file that cannot be opened (a
// locked keychain, a damaged disk, a newer version of the app) is kept, the
// user is told, and the next save moves it aside instead of writing over it.
//
// Nothing here logs content; failures log an error code only.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  PERSONAL_CONTEXT_SCHEMA, SESSION_TYPES, emptyInterviewProfile, isSessionType,
  type InterviewProfile, type InterviewProfileStorageStatus,
} from '../../../src/types/interviewProfile';
import { decryptCredentialBlob, deriveFallbackKey, encryptCredentialBlob } from '../credentialFallbackCrypto';
import { readPersonalContext } from './personalContext';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export interface InterviewProfileStoreDeps {
  dir: string;
  safeStorage: SafeStorageLike;
  now?: () => number;
}

export interface LoadedProfile {
  profile: InterviewProfile;
  storage: InterviewProfileStorageStatus;
  weakEncryption: boolean;
}

const FILE = 'interview-profile.enc';
const SALT_FILE = 'interview-profile.salt';
const KEPT_FILE_RE = /^interview-profile\.unreadable-\d+\.enc$/;
const KEYSTORE_MAGIC = Buffer.from('TLIPK1', 'ascii');
const APP_KEY_MAGIC = Buffer.from('TLIPF1', 'ascii');

/** Error code for a log line. Never the message: a parser's message can quote the text it failed on. */
const codeOf = (error: unknown): string => String((error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown');
const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

/** A saved profile back from JSON. null when it is not one this version can read. */
export function readSavedProfile(json: string): InterviewProfile | null {
  let raw: any;
  try { raw = JSON.parse(json); } catch { return null; }
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return null;
  const personal = readPersonalContext(raw.personal ?? { schema: PERSONAL_CONTEXT_SCHEMA }, { allowEmpty: true });
  if (!personal.ok) return null;
  const profile = emptyInterviewProfile();
  profile.enabled = raw.enabled !== false;
  if (isSessionType(raw.sessionType)) profile.sessionType = raw.sessionType;
  for (const type of SESSION_TYPES) {
    if (typeof raw.sessionContexts?.[type] === 'string') profile.sessionContexts[type] = raw.sessionContexts[type];
  }
  if (typeof raw.resume === 'string') profile.resume = raw.resume;
  if (typeof raw.notes === 'string') profile.notes = raw.notes;
  profile.personal = personal.context;
  return profile;
}

/** Windows virus scanners hold a file open for a moment after it is written: EPERM, EBUSY or EACCES, gone on a retry. */
async function retryWhileLocked<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await work(); } catch (error) {
      if (attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(codeOf(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 30 * 2 ** attempt));
    }
  }
}

export class InterviewProfileStore {
  private readonly file: string;
  private readonly saltFile: string;
  private appKey: Buffer | null = null;
  /** Saves and deletes run one at a time, in the order they were asked for. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The file on disk could not be opened: move it aside before writing. */
  private keepExisting = false;

  constructor(private readonly deps: InterviewProfileStoreDeps) {
    this.file = path.join(deps.dir, FILE);
    this.saltFile = path.join(deps.dir, SALT_FILE);
  }

  load(): Promise<LoadedProfile> {
    return this.enqueue(() => this.read());
  }

  save(profile: InterviewProfile): Promise<{ weakEncryption: boolean }> {
    return this.enqueue(async () => {
      const { data, weak } = await this.encrypt(JSON.stringify(profile));
      await fs.promises.mkdir(this.deps.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      const handle = await fs.promises.open(tmp, 'w', 0o600);
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (this.keepExisting) {
        const kept = path.join(this.deps.dir, `interview-profile.unreadable-${(this.deps.now ?? Date.now)()}.enc`);
        try { await retryWhileLocked(() => fs.promises.rename(this.file, kept)); } catch (error) { if (!isMissing(error)) throw error; }
        this.keepExisting = false;
      }
      await retryWhileLocked(() => fs.promises.rename(tmp, this.file));
      return { weakEncryption: weak };
    });
  }

  /** "Delete everything": the profile, the app key's salt, and any file that was kept aside. */
  deleteAll(): Promise<void> {
    return this.enqueue(async () => {
      const names = await fs.promises.readdir(this.deps.dir).catch((error) => { if (isMissing(error)) return [] as string[]; throw error; });
      for (const name of names) {
        if (name !== FILE && name !== `${FILE}.tmp` && name !== SALT_FILE && !KEPT_FILE_RE.test(name)) continue;
        await retryWhileLocked(() => fs.promises.rm(path.join(this.deps.dir, name), { force: true }));
      }
      this.keepExisting = false;
      this.appKey = null;
    });
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<LoadedProfile> {
    let data: Buffer;
    try {
      data = await fs.promises.readFile(this.file);
    } catch (error) {
      if (isMissing(error)) {
        this.keepExisting = false;
        return { profile: emptyInterviewProfile(), storage: 'ok', weakEncryption: !this.keyStoreAvailable() };
      }
      return this.unreadable(codeOf(error));
    }
    const magic = data.subarray(0, KEYSTORE_MAGIC.length);
    const body = data.subarray(KEYSTORE_MAGIC.length);
    let json: string;
    const weak = magic.equals(APP_KEY_MAGIC);
    try {
      if (weak) json = decryptCredentialBlob(body, await this.getAppKey(false));
      else if (magic.equals(KEYSTORE_MAGIC)) json = this.deps.safeStorage.decryptString(body);
      else return this.unreadable('format');
    } catch (error) {
      return this.unreadable(codeOf(error));
    }
    const profile = readSavedProfile(json);
    if (!profile) return this.unreadable('content');
    this.keepExisting = false;
    return { profile, storage: 'ok', weakEncryption: weak };
  }

  private unreadable(code: string): LoadedProfile {
    console.warn(`[InterviewProfile] The saved profile could not be opened (${code}); the file is kept`);
    this.keepExisting = true;
    return { profile: emptyInterviewProfile(), storage: 'unreadable', weakEncryption: !this.keyStoreAvailable() };
  }

  private keyStoreAvailable(): boolean {
    try { return this.deps.safeStorage.isEncryptionAvailable(); } catch { return false; }
  }

  private async encrypt(json: string): Promise<{ data: Buffer; weak: boolean }> {
    if (this.keyStoreAvailable()) {
      try {
        return { data: Buffer.concat([KEYSTORE_MAGIC, this.deps.safeStorage.encryptString(json)]), weak: false };
      } catch (error) {
        // Available, and still refuses: an unsigned build, or a keychain prompt that was declined.
        console.warn(`[InterviewProfile] The system key store refused (${codeOf(error)}); using the app key`);
      }
    }
    return { data: Buffer.concat([APP_KEY_MAGIC, encryptCredentialBlob(json, await this.getAppKey(true))]), weak: true };
  }

  private async getAppKey(create: boolean): Promise<Buffer> {
    if (this.appKey) return this.appKey;
    let salt: Buffer | null = null;
    try { salt = await fs.promises.readFile(this.saltFile); } catch (error) { if (!isMissing(error) || !create) throw error; }
    if (!salt || salt.length < 16) {
      if (!create) throw new Error('salt');
      salt = crypto.randomBytes(16);
      await fs.promises.mkdir(this.deps.dir, { recursive: true });
      await fs.promises.writeFile(this.saltFile, salt, { mode: 0o600 });
    }
    this.appKey = deriveFallbackKey(['talkloom-interview-profile', 'v1'], salt);
    return this.appKey;
  }
}

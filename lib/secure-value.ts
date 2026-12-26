/**
 * Small secrets in the phone's own encrypted storage: the Android Keystore,
 * the iOS Keychain (SEC-2). Used for the sign-in token (`lib/auth-storage.ts`)
 * and the app-lock PIN record (`lib/security.ts`).
 *
 * Nothing here throws or waits for ever. On some phones the Keystore loses its
 * key, refuses, or hangs, and these calls stand between a cold start and Home:
 * each answers within `TIMEOUT_MS`, and the caller decides what a failure
 * means.
 */
type SecureStoreModule = typeof import('expo-secure-store');

const TIMEOUT_MS = 3000;

export type SecureRead =
  | { status: 'found'; value: string }
  /** Never saved, or saved under a key this install doesn't have (a reinstall). */
  | { status: 'missing' }
  /** Storage failed or took too long. The value may still be there next time. */
  | { status: 'failed' };

/**
 * Loaded on use, not on import: importing a native module the build doesn't
 * have throws, and this file is imported by the first screen.
 */
const loadModule = (): SecureStoreModule | null => {
  try {
    return require('expo-secure-store') as SecureStoreModule;
  } catch {
    return null;
  }
};

const withTimeout = <T>(work: Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('secure storage timed out')), TIMEOUT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });

/** Secure storage takes letters, digits, ".", "-" and "_" only. */
const safeKey = (key: string) => key.replace(/[^\w.-]/g, '_');

export const readSecureValue = async (key: string): Promise<SecureRead> => {
  const store = loadModule();
  if (!store) return { status: 'failed' };
  try {
    const value = await withTimeout(store.getItemAsync(safeKey(key)));
    return value === null ? { status: 'missing' } : { status: 'found', value };
  } catch {
    return { status: 'failed' };
  }
};

/**
 * True only once the value has been read back unchanged. Some phones accept a
 * write and cannot read it again; the caller is about to delete the only other
 * copy on the strength of this answer.
 */
export const writeSecureValue = async (key: string, value: string): Promise<boolean> => {
  const store = loadModule();
  if (!store) return false;
  try {
    await withTimeout(store.setItemAsync(safeKey(key), value));
  } catch {
    return false;
  }
  const saved = await readSecureValue(key);
  return saved.status === 'found' && saved.value === value;
};

export const deleteSecureValue = async (key: string): Promise<void> => {
  const store = loadModule();
  if (!store) return;
  await withTimeout(store.deleteItemAsync(safeKey(key))).catch(() => undefined);
};

/** Runs jobs one after another, so a slow write can't land on a newer one. */
export const createSerialQueue = () => {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const next = last.then(job, job);
    last = next.catch(() => undefined);
    return next;
  };
};

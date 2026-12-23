import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

import {
  createSerialQueue,
  deleteSecureValue,
  readSecureValue,
  writeSecureValue,
} from './secure-value';

/**
 * Where the signed-in person is kept (SEC-2).
 *
 * The profile stays in AsyncStorage, as before. The session token, which is
 * what opens the account, goes to the phone's encrypted storage, and the
 * profile carries `tokenIsSecure` to say so.
 *
 * Updating from 1.10 or earlier, the token is found beside the profile. The
 * app signs in with it at once and moves it in the background: write it
 * securely, read it back, and only then drop the plain copy. A kill at any
 * point leaves at least one good copy, and the next launch finishes the move.
 *
 * When secure storage doesn't work on a phone, the token stays where it was
 * and the person stays signed in, exactly as in 1.10.
 */
const TOKEN_KEY = 'finnri_session_token';

type WithSession = { user: unknown; token: string | null };
type Stored<S> = StorageValue<S> & { tokenIsSecure?: boolean };

export const createAuthStorage = <S extends WithSession>(): PersistStorage<S> => {
  const inOrder = createSerialQueue();
  /** The token secure storage is known to hold, so a profile edit skips the Keystore. */
  let securedToken: string | null = null;

  const save = async (name: string, value: StorageValue<S>) => {
    const { token } = value.state;
    if (!token) {
      // Signed out. The profile goes first: a kill between the two must leave
      // the person signed out, not signed in.
      await AsyncStorage.setItem(name, JSON.stringify(value));
      securedToken = null;
      await deleteSecureValue(TOKEN_KEY);
      return;
    }
    const isSecure = token === securedToken || (await writeSecureValue(TOKEN_KEY, token));
    securedToken = isSecure ? token : null;
    const stored: Stored<S> = isSecure
      ? { ...value, state: { ...value.state, token: null }, tokenIsSecure: true }
      : value;
    await AsyncStorage.setItem(name, JSON.stringify(stored));
  };

  const load = async (name: string): Promise<StorageValue<S> | null> => {
    const raw = await AsyncStorage.getItem(name);
    if (!raw) {
      // A fresh install. iOS keeps the Keychain through an uninstall, and a
      // token from the last install must not sit there unused.
      void inOrder(() => deleteSecureValue(TOKEN_KEY));
      return null;
    }
    const { tokenIsSecure, ...value } = JSON.parse(raw) as Stored<S>;

    if (value.state.token) {
      // From 1.10 or earlier, or saved here because secure storage failed.
      // Either way this copy is the newest; try to move it.
      void inOrder(() => save(name, value)).catch(() => undefined);
      return value;
    }
    if (!tokenIsSecure) return value;

    let read = await readSecureValue(TOKEN_KEY);
    if (read.status === 'failed') read = await readSecureValue(TOKEN_KEY);
    if (read.status === 'found') {
      securedToken = read.value;
      return { ...value, state: { ...value.state, token: read.value } };
    }
    // Lost with the Keystore's key, or out of reach this time. A profile with
    // no token would open a Home where every request fails; signed out, the
    // person signs in and has everything back. Nothing is deleted here, so if
    // it was a passing failure the next launch is signed in again.
    return { ...value, state: { ...value.state, user: null, token: null } };
  };

  return {
    // An error here would leave the store waiting for ever, and the app on its
    // splash screen: unreadable storage is a signed-out launch.
    getItem: (name) => load(name).catch(() => null),
    setItem: (name, value) => inOrder(() => save(name, value)).catch(() => undefined),
    removeItem: (name) =>
      inOrder(async () => {
        await AsyncStorage.removeItem(name);
        securedToken = null;
        await deleteSecureValue(TOKEN_KEY);
      }).catch(() => undefined),
  };
};

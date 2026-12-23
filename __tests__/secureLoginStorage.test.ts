/**
 * SEC-2: updating from 1.10 must keep people signed in with their PIN, on
 * phones where secure storage works, fails, hangs or forgets.
 */
type Disk = Map<string, string>;

const USER = {
  uuid: 'u1',
  is_guest: false,
  username: 'Asha',
  email: 'asha@example.com',
  has_pin: true,
};
const PIN_KEY = 'finnri_security_pin:u1';
const TOKEN_KEY = 'finnri_session_token';
/** What 1.10 left behind: the token beside the profile, the PIN record in the open. */
const AUTH_1_10 = JSON.stringify({ state: { user: USER, token: 'fnr_old' }, version: 0 });

type KeystoreMode = 'works' | 'throws' | 'hangs' | 'write-only' | 'absent';

let plain: Disk;
let secure: Disk;
let mode: KeystoreMode;

/** One launch of the app: fresh modules over the same disk. */
const launch = () => {
  jest.resetModules();
  jest.doMock('@react-native-async-storage/async-storage', () => ({
    __esModule: true,
    default: {
      getItem: async (key: string) => plain.get(key) ?? null,
      setItem: async (key: string, value: string) => void plain.set(key, value),
      removeItem: async (key: string) => void plain.delete(key),
    },
  }));
  jest.doMock('expo-secure-store', () => {
    if (mode === 'absent') throw new Error("Cannot find native module 'ExpoSecureStore'");
    const run = async <T>(work: () => T): Promise<T> => {
      if (mode === 'throws') throw new Error('KeyStoreException');
      if (mode === 'hangs') return new Promise<T>(() => undefined);
      return work();
    };
    const check = (key: string) => {
      if (!/^[\w.-]+$/.test(key)) throw new Error(`Invalid key ${key}`);
    };
    return {
      getItemAsync: (key: string) =>
        run(() => {
          check(key);
          return mode === 'write-only' ? null : (secure.get(key) ?? null);
        }),
      setItemAsync: (key: string, value: string) =>
        run(() => {
          check(key);
          secure.set(key, value);
        }),
      deleteItemAsync: (key: string) => run(() => void secure.delete(key)),
    };
  });
  const { useAuthStore } =
    require('@/hooks/use-auth-store') as typeof import('@/hooks/use-auth-store');
  const security = require('@/lib/security') as typeof import('@/lib/security');
  return { store: useAuthStore, security };
};

const settle = async (ms = 50) => {
  await jest.advanceTimersByTimeAsync(ms);
};
const start = async (ms?: number) => {
  const app = launch();
  await settle(ms);
  expect(app.store.persist.hasHydrated()).toBe(true);
  return app;
};
const session = (app: ReturnType<typeof launch>) => ({
  name: app.store.getState().user?.username ?? null,
  token: app.store.getState().token,
});

/** The PIN record 1.10 wrote for 4821, made by the same hashing code. */
const pinRecordFrom110 = async () => {
  mode = 'throws';
  const { security } = launch();
  await security.saveLocalSecurityPin('u1', '4821');
  return plain.get(PIN_KEY)!;
};

beforeEach(async () => {
  jest.useFakeTimers();
  plain = new Map();
  secure = new Map();
  const pin = await pinRecordFrom110();
  plain = new Map([
    ['auth-storage', AUTH_1_10],
    [PIN_KEY, pin],
  ]);
  secure = new Map();
  mode = 'works';
});
afterEach(() => jest.useRealTimers());

describe('updating from 1.10', () => {
  it('stays signed in, and moves the token out of the open', async () => {
    const first = await start();
    expect(session(first)).toEqual({ name: 'Asha', token: 'fnr_old' });
    expect(plain.get('auth-storage')).not.toContain('fnr_old');
    expect(plain.get('auth-storage')).toContain('asha@example.com');
    expect(secure.get(TOKEN_KEY)).toBe('fnr_old');
    // And again from the new place.
    expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_old' });
  });

  it('keeps the same PIN and moves its record', async () => {
    const { security } = await start();
    const record = plain.get(PIN_KEY)!;
    expect(await security.checkLocalSecurityPin('u1', '1357')).toBe('wrong');
    expect(await security.checkLocalSecurityPin('u1', '4821')).toBe('correct');
    expect(plain.get(PIN_KEY)).toBe('{"secure":true}');
    expect([...secure.values()]).toContain(record);
    const next = await start();
    expect(await next.security.checkLocalSecurityPin('u1', '4821')).toBe('correct');
  });

  it('moves the PIN of someone who only ever uses a fingerprint', async () => {
    const { security } = await start();
    await security.secureLocalSecurityPin('u1');
    expect(plain.get(PIN_KEY)).toBe('{"secure":true}');
  });

  it.each<KeystoreMode>(['throws', 'hangs', 'write-only', 'absent'])(
    'works as 1.10 did when secure storage %s',
    async (broken) => {
      mode = broken;
      const app = await start();
      expect(session(app)).toEqual({ name: 'Asha', token: 'fnr_old' });
      await settle(20_000);
      expect(plain.get('auth-storage')).toContain('fnr_old');
      const check = app.security.checkLocalSecurityPin('u1', '4821');
      await settle(20_000);
      expect(await check).toBe('correct');

      // A new sign-in is kept too, and a later launch that works moves it.
      app.store.getState().setAuth(USER, 'fnr_new');
      await settle(20_000);
      mode = 'works';
      expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_new' });
      expect(plain.get('auth-storage')).not.toContain('fnr_new');
      expect(secure.get(TOKEN_KEY)).toBe('fnr_new');
    }
  );

  it('survives being killed after the secure write and before the plain one goes', async () => {
    secure.set(TOKEN_KEY, 'fnr_old');
    expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_old' });
    expect(plain.get('auth-storage')).not.toContain('fnr_old');
  });
});

describe('after the move', () => {
  beforeEach(async () => {
    const app = await start();
    await app.security.secureLocalSecurityPin('u1');
  });

  it('signs out for good, on both sides', async () => {
    const app = await start();
    app.store.getState().clearAuth();
    await settle();
    expect(secure.has(TOKEN_KEY)).toBe(false);
    expect(session(await start())).toEqual({ name: null, token: null });
  });

  it('keeps profile edits and the token apart', async () => {
    const app = await start();
    app.store.getState().updateUser({ stealth_mode: true });
    await settle();
    expect(plain.get('auth-storage')).toContain('"stealth_mode":true');
    expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_old' });
  });

  it('ends on the last of several quick changes', async () => {
    const app = await start();
    app.store.getState().setAuth(USER, 'fnr_a');
    app.store.getState().clearAuth();
    app.store.getState().setAuth({ ...USER, username: 'Ravi' }, 'fnr_b');
    await settle();
    expect(session(await start())).toEqual({ name: 'Ravi', token: 'fnr_b' });
  });

  it('shows sign-in when the phone lost its key, and Home again if it was passing', async () => {
    mode = 'throws';
    const app = await start();
    expect(session(app)).toEqual({ name: null, token: null });
    expect(await app.security.checkLocalSecurityPin('u1', '4821')).toBe('unreadable');
    // Not a PIN anyone could type, so the lock must not be offered on it.
    expect(await app.security.hasLocalSecurityPin('u1')).toBe(false);
    mode = 'works';
    expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_old' });
  });

  it('never waits for ever on a keystore that hangs', async () => {
    mode = 'hangs';
    const app = await start(6_500);
    expect(session(app)).toEqual({ name: null, token: null });
  });

  it('starts clean when a backup or a phone transfer brings the profile without its key', async () => {
    secure.clear();
    const app = await start();
    expect(session(app)).toEqual({ name: null, token: null });
    app.store.getState().setAuth(USER, 'fnr_again');
    await settle();
    expect(session(await start())).toEqual({ name: 'Asha', token: 'fnr_again' });
    // A new PIN replaces the lost one.
    await app.security.saveLocalSecurityPin('u1', '7351');
    expect(await app.security.checkLocalSecurityPin('u1', '7351')).toBe('correct');
  });

  it('ignores what an earlier install left in the iOS Keychain', async () => {
    plain.clear();
    const app = await start();
    expect(session(app)).toEqual({ name: null, token: null });
    expect(secure.has(TOKEN_KEY)).toBe(false);
    expect(await app.security.hasLocalSecurityPin('u1')).toBe(false);
  });
});

it('opens signed out, never stuck, when the saved profile is damaged', async () => {
  plain.set('auth-storage', '{not json');
  expect(session(await start())).toEqual({ name: null, token: null });
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuthStore, type User } from '@/hooks/use-auth-store';
import { startRecentsPrivacy } from '@/lib/recents-privacy';

/** SEC-9: with an app lock on, Recents shows no picture of the app. */

const mockNative: { module: { setHiddenInRecents?: jest.Mock } | null } = { module: null };
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  // A stand-in that reads the current module on each call, so a test can take
  // the method, or the whole module, away.
  requireOptionalNativeModule: (name: string) =>
    name === 'FinnriTheme'
      ? {
          get setHiddenInRecents() {
            return mockNative.module?.setHiddenInRecents;
          },
          dropSharedText: () => undefined,
        }
      : null,
}));

const user = (lock: Partial<User> = {}): User => ({
  uuid: 'me',
  is_guest: false,
  username: 'A',
  ...lock,
});

let setHidden: jest.Mock;
let stop: () => void = () => undefined;
const sent = () => setHidden.mock.calls.map(([hidden]) => hidden);

beforeEach(() => {
  setHidden = jest.fn();
  mockNative.module = { setHiddenInRecents: setHidden };
  useAuthStore.setState({ user: null, token: null });
});
afterEach(() => stop());

describe('recents privacy', () => {
  it.each([
    ['signed out', null, false],
    ['no lock', user({ has_pin: false, biometrics_enabled: false }), false],
    ['a PIN', user({ has_pin: true }), true],
    ['a fingerprint only', user({ biometrics_enabled: true }), true],
  ])('starts right for %s', (_name, current, hidden) => {
    useAuthStore.setState({ user: current });
    stop = startRecentsPrivacy();
    expect(sent()).toEqual([hidden]);
  });

  it('hides once the saved user is read off disk at launch', async () => {
    stop = startRecentsPrivacy();
    expect(sent()).toEqual([false]);
    await AsyncStorage.setItem(
      'auth-storage',
      JSON.stringify({ state: { user: user({ has_pin: true }), token: 't' }, version: 0 })
    );
    await useAuthStore.persist.rehydrate();
    expect(sent()).toEqual([false, true]);
  });

  it('follows the lock switched on and off in Security', () => {
    useAuthStore.setState({ user: user() });
    stop = startRecentsPrivacy();
    const { updateUser } = useAuthStore.getState();
    updateUser({ has_pin: true });
    updateUser({ biometrics_enabled: true });
    updateUser({ has_pin: false }); // the fingerprint still locks it
    updateUser({ biometrics_enabled: false });
    expect(sent()).toEqual([false, true, false]);
  });

  it('follows sign-in and sign-out', () => {
    stop = startRecentsPrivacy();
    useAuthStore.getState().setAuth(user({ has_pin: true }), 't');
    useAuthStore.getState().clearAuth();
    expect(sent()).toEqual([false, true, false]);
  });

  it('stopping leaves the app hidden', () => {
    useAuthStore.setState({ user: user({ has_pin: true }) });
    startRecentsPrivacy()();
    useAuthStore.getState().clearAuth();
    expect(sent()).toEqual([true]);
  });

  it('a build without the native method is left alone', () => {
    mockNative.module = {};
    stop = startRecentsPrivacy();
    expect(() => useAuthStore.getState().setAuth(user({ has_pin: true }), 't')).not.toThrow();
  });

  it('so is a platform without the native module', () => {
    jest.isolateModules(() => {
      jest.doMock('expo', () => ({ requireOptionalNativeModule: () => null }));
      const { startRecentsPrivacy: start } = require('@/lib/recents-privacy');
      const { useAuthStore: store } = require('@/hooks/use-auth-store');
      const end = start();
      expect(() => store.setState({ user: user({ has_pin: true }) })).not.toThrow();
      end();
    });
  });
});

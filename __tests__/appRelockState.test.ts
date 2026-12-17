import { useAuthStore } from '@/hooks/use-auth-store';
import {
  RELOCK_AFTER_MS,
  isAppRelocked,
  noteBackgrounded,
  noteForegrounded,
  relockIfDue,
  unlockApp,
  useAppRelock,
} from '@/lib/app-relock';
import { isLaunchSettled, useLaunchHandoff } from '@/lib/launch-handoff';

const T0 = 1_765_500_000_000;

const signIn = (pin: boolean, biometrics = false) =>
  useAuthStore.setState({
    user: { uuid: 'me', is_guest: false, username: 'A', has_pin: pin, biometrics_enabled: biometrics },
    token: 't',
  });

beforeEach(() => {
  useAppRelock.setState({ locked: false, backgroundedAt: null });
  useLaunchHandoff.setState({ settled: true });
  signIn(true);
});

describe('app-relock', () => {
  it('locks once the hour has passed, and holds what arrives from then on', () => {
    noteBackgrounded(T0);
    expect(noteForegrounded(T0 + RELOCK_AFTER_MS)).toBe(true);
    expect(isAppRelocked()).toBe(true);
    expect(isLaunchSettled()).toBe(false);
    unlockApp();
    expect(isAppRelocked()).toBe(false);
  });

  it('the clock starts at the first trip out and resets on return', () => {
    noteBackgrounded(T0);
    noteBackgrounded(T0 + RELOCK_AFTER_MS / 2); // a second report keeps the first time
    expect(relockIfDue(T0 + RELOCK_AFTER_MS)).toBe(true);
    unlockApp();

    noteBackgrounded(T0);
    expect(noteForegrounded(T0 + RELOCK_AFTER_MS - 1)).toBe(false);
    // Back in front: the earlier trip no longer counts.
    expect(relockIfDue(T0 + 10 * RELOCK_AFTER_MS)).toBe(false);
  });

  it('a fingerprint-only lock counts as a lock', () => {
    signIn(false, true);
    noteBackgrounded(T0);
    expect(noteForegrounded(T0 + RELOCK_AFTER_MS)).toBe(true);
  });

  it('never during a launch the cold-start PIN screen or splash still owns', () => {
    useLaunchHandoff.setState({ settled: false });
    noteBackgrounded(T0);
    expect(noteForegrounded(T0 + 10 * RELOCK_AFTER_MS)).toBe(false);
  });

  it('never for somebody signed out', () => {
    useAuthStore.setState({ user: null, token: null });
    noteBackgrounded(T0);
    expect(noteForegrounded(T0 + 10 * RELOCK_AFTER_MS)).toBe(false);
  });
});

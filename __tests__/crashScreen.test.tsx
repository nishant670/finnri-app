/**
 * APP-2: a render error shows a way out instead of a white screen, is
 * reported without the screen's data, and never walks past the app lock.
 * Against the real router, with the boundaries wired the way `app/_layout.tsx`
 * wires them.
 */
import React from 'react';
import { Text } from 'react-native';
import { Stack, Tabs, router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import {
  RootCrashBoundary,
  ScreenCrashBoundary,
  forgetReportedCrashes,
} from '@/components/errors/CrashScreen';
import { RelockOverlay } from '@/components/security/RelockOverlay';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useAppRelock } from '@/lib/app-relock';
import { reportHandledError } from '@/lib/crash-reporting';

jest.mock('@/lib/crash-reporting', () => ({ reportHandledError: jest.fn() }));
jest.mock('@/components/auth/AuthPinLoginScreen', () => {
  const { Text: T } = require('react-native');
  return { AuthPinLoginScreen: () => <T>Unlock</T> };
});
jest.mock('@/lib/push-device', () => ({ unregisterPushDevice: jest.fn(() => Promise.resolve()) }));

/** Which routes throw on their next render. */
let broken = new Set<string>();

const Boom = ({ name }: { name: string }) => {
  if (broken.has(name)) throw new Error(`Spent ₹4,500 at Secret Merchant (${name})`);
  return <Text>{`${name} ok`}</Text>;
};

const RootLayout = () => (
  <>
    <Stack screenOptions={{ headerShown: false }} unstable_screenErrorBoundary={ScreenCrashBoundary} />
    <RelockOverlay />
  </>
);

const routes = {
  _layout: { default: RootLayout, ErrorBoundary: RootCrashBoundary },
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/index': () => <Boom name="home" />,
  '(tabs)/money': () => <Boom name="money" />,
  'entry/[id]': () => <Boom name="entry" />,
  lock: () => <Boom name="lock" />,
};

const crashed = () => screen.queryByTestId('crash-screen') !== null;

let consoleError: jest.SpyInstance;

beforeEach(() => {
  broken = new Set();
  jest.mocked(reportHandledError).mockClear();
  forgetReportedCrashes();
  useAppRelock.setState({ locked: false, backgroundedAt: null });
  useAuthStore.setState({
    user: { uuid: 'me', is_guest: false, username: 'A', has_pin: true },
    token: 'token-a',
  });
  // React logs every caught render error; the noise is the point of the test.
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => consoleError.mockRestore());

const openEntry = async () => {
  await renderRouter(routes, { initialUrl: '/' });
  await act(async () => router.push('/entry/42'));
};

describe('a screen that throws', () => {
  it('shows the crash screen, reported by route pattern with no ids or extras', async () => {
    broken.add('entry');
    await openEntry();

    expect(crashed()).toBe(true);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(reportHandledError).toHaveBeenCalledTimes(1);
    const [error, context] = jest.mocked(reportHandledError).mock.calls[0];
    expect(error).toBeInstanceOf(Error);
    expect(context).toEqual({ where: 'ErrorBoundary', boundary: 'screen', route: 'entry/[id]' });
    expect(JSON.stringify(context)).not.toContain('42');
  });

  it('a screen that keeps throwing is reported once, not once per Try again', async () => {
    broken.add('entry');
    await openEntry();
    await fireEvent.press(screen.getByText('Try again'));
    await fireEvent.press(screen.getByText('Try again'));
    expect(crashed()).toBe(true);
    expect(reportHandledError).toHaveBeenCalledTimes(1);
  });

  it('Try again recovers once the screen renders', async () => {
    broken.add('entry');
    await openEntry();
    expect(crashed()).toBe(true);

    broken.delete('entry');
    await fireEvent.press(screen.getByText('Try again'));
    expect(crashed()).toBe(false);
    expect(screen.getByText('entry ok')).toBeTruthy();
  });

  it('Go to Home leaves the broken screen and keeps the person signed in', async () => {
    broken.add('entry');
    await openEntry();

    await fireEvent.press(screen.getByText('Go to Home'));
    expect(crashed()).toBe(false);
    expect(screen.getByText('home ok')).toBeTruthy();
    expect(useAuthStore.getState().token).toBe('token-a');
  });

  it('a broken tab takes out that tab only; the tab bar still works', async () => {
    broken.add('money');
    await renderRouter(routes, { initialUrl: '/money' });
    expect(crashed()).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: /index/ }));
    expect(screen.getByText('home ok')).toBeTruthy();
  });
});

describe('the app lock still guards', () => {
  it('a crash on the PIN screen offers no way past it', async () => {
    broken.add('lock');
    await renderRouter(routes, { initialUrl: '/lock' });

    expect(crashed()).toBe(true);
    expect(screen.getByText('Try again')).toBeTruthy();
    expect(screen.queryByText('Go to Home')).toBeNull();
  });

  it('the re-lock still covers a crash screen', async () => {
    broken.add('entry');
    await openEntry();
    expect(crashed()).toBe(true);

    await act(async () => useAppRelock.setState({ locked: true }));
    expect(screen.getByText('Unlock')).toBeTruthy();
  });

  it('nobody signed out is offered Home', async () => {
    useAuthStore.setState({ user: undefined, token: undefined } as never);
    broken.add('entry');
    await openEntry();

    expect(crashed()).toBe(true);
    expect(screen.queryByText('Go to Home')).toBeNull();
  });
});

describe('a crash in the root layout', () => {
  it('falls back to the root screen, which only offers a fresh start', async () => {
    let layoutBroken = true;
    const BrokenLayout = () => {
      if (layoutBroken) throw new Error('provider failed');
      return <RootLayout />;
    };
    await renderRouter(
      { ...routes, _layout: { default: BrokenLayout, ErrorBoundary: RootCrashBoundary } },
      { initialUrl: '/' }
    );

    expect(crashed()).toBe(true);
    expect(screen.queryByText('Go to Home')).toBeNull();
    expect(jest.mocked(reportHandledError).mock.calls[0][1]).toMatchObject({ boundary: 'root' });

    layoutBroken = false;
    await fireEvent.press(screen.getByText('Try again'));
    expect(screen.getByText('home ok')).toBeTruthy();
  });
});

/**
 * SEC-9: the app lock comes back after time in the background, over the screen
 * that was open, and holds what arrives until it is passed. Against the real
 * router and link gate.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Text } from 'react-native';
import { Stack, Tabs, router, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { routingQueue } from 'expo-router/build/global-state/routingQueue';
import { store } from 'expo-router/build/global-state/store';

import * as nativeIntent from '@/app/+native-intent';
import LockScreen from '@/app/lock';
import { RelockOverlay } from '@/components/security/RelockOverlay';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useWidgetHandoff } from '@/hooks/use-widget-handoff';
import { RELOCK_AFTER_MS, useAppRelock } from '@/lib/app-relock';
import { beginLaunch, settleLaunch, useLaunchHandoff } from '@/lib/launch-handoff';
import { markAppLaunching, markAppOpen } from '@/lib/push-tap';

jest.mock('@/components/auth/AuthPinLoginScreen', () => {
  const { Pressable: P, Text: T, View } = require('react-native');
  return {
    AuthPinLoginScreen: ({
      onContinue,
      onSecondary,
    }: {
      onContinue: (pin: string) => void;
      onSecondary: () => void;
    }) => (
      <View>
        <P onPress={() => onContinue('biometric_success')}>
          <T>Unlock</T>
        </P>
        <P onPress={onSecondary}>
          <T>Switch account</T>
        </P>
      </View>
    ),
  };
});
jest.mock('@/lib/push-device', () => ({ unregisterPushDevice: jest.fn(() => Promise.resolve()) }));

let events: string[] = [];

function Home() {
  const { captureFile, compose } = useLocalSearchParams<{ captureFile?: string; compose?: string }>();
  const onCapture = useCallback((uri: string) => events.push(`Home reads ${uri}`), []);
  const onTyping = useCallback(() => events.push('Home opens typing'), []);
  useWidgetHandoff({ captureFile, compose, onCapture, onTyping });
  return <Text>home</Text>;
}

/** A screen with something typed into it: it must survive the lock. */
function Details() {
  const [mounts] = useState(() => {
    events.push('mount Details');
    return 1;
  });
  return <Text>{`details ${mounts}`}</Text>;
}

function Invite() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  useEffect(() => {
    events.push(`mount Invite ${token}`);
  }, [token]);
  return <Text>invite</Text>;
}

const RootLayout = () => (
  <>
    <Stack screenOptions={{ headerShown: false }} />
    <RelockOverlay />
  </>
);

const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/index': Home,
  details: Details,
  lock: LockScreen,
  auth: () => <Text>sign in</Text>,
  'invite/split/[token]': Invite,
  '+native-intent': nativeIntent,
};

let urlListeners: ((event: { url: string }) => void)[] = [];
jest.spyOn(Linking, 'addEventListener').mockImplementation(((
  _type: string,
  listener: (event: { url: string }) => void
) => {
  urlListeners.push(listener);
  return { remove: () => (urlListeners = urlListeners.filter((l) => l !== listener)) };
}) as never);

let appStateListeners: ((state: string) => void)[] = [];
jest.spyOn(AppState, 'addEventListener').mockImplementation(((
  _type: string,
  listener: (state: string) => void
) => {
  appStateListeners.push(listener);
  return { remove: () => (appStateListeners = appStateListeners.filter((l) => l !== listener)) };
}) as never);

const settle = async () => {
  await act(async () => {
    routingQueue.run(store.navigationRef as never);
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
};

const openUrl = async (url: string) => {
  await act(async () => {
    await Promise.all(urlListeners.map((listener) => listener({ url })));
  });
  await settle();
};

const appGoes = async (state: 'background' | 'active') => {
  await act(async () => {
    appStateListeners.forEach((listener) => listener(state));
  });
  await settle();
};

/** Away from the app for `ms`. */
const away = async (ms: number) => {
  await appGoes('background');
  await act(async () => {
    jest.setSystemTime(Date.now() + ms);
  });
};

/** A running app, past its launch, on the Details screen. */
const openOnDetails = async ({ pin = true }: { pin?: boolean } = {}) => {
  useAuthStore.setState({
    user: { uuid: 'me', is_guest: false, username: 'A', has_pin: pin },
    token: 'token-a',
  });
  beginLaunch();
  await renderRouter(routes, { initialUrl: '/' });
  await act(async () => {
    settleLaunch({ toHome: true });
    markAppOpen((destination) => router.push(destination));
    router.push('/details' as never);
  });
  await settle();
  expect(screen.getByText('details 1')).toBeTruthy();
};

const locked = () => screen.queryByText('Unlock') !== null;

beforeEach(() => {
  events = [];
  markAppLaunching();
  useAppRelock.setState({ locked: false, backgroundedAt: null });
  useLaunchHandoff.setState({
    settled: false,
    captureUri: null,
    lastCaptureUri: null,
    typingRequested: false,
  });
});

describe('re-lock after time in the background', () => {
  it('coming back within the hour does not lock', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS - 1000);
    await appGoes('active');
    expect(locked()).toBe(false);
  });

  it('an hour away locks over the same screen, and unlocking returns to it', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS);
    await appGoes('active');
    expect(locked()).toBe(true);
    expect(screen.getByText('details 1')).toBeTruthy();

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(locked()).toBe(false);
    // The same screen, not a new one: whatever was typed is still there.
    expect(screen.getByText('details 1')).toBeTruthy();
    expect(events.filter((e) => e === 'mount Details')).toHaveLength(1);
  });

  it('never locks somebody without an app lock', async () => {
    await openOnDetails({ pin: false });
    await away(10 * RELOCK_AFTER_MS);
    await appGoes('active');
    expect(locked()).toBe(false);
  });

  it('a link that brings the app back waits behind the lock, then opens', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS);
    // The link can arrive before the app reports being active.
    await openUrl('finnri://invite/split/abc');
    await appGoes('active');
    expect(locked()).toBe(true);
    expect(events).not.toContain('mount Invite abc');

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(events).toContain('mount Invite abc');
  });

  it('a widget recording waits behind the lock, and Home reads it once after unlock', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS);
    await appGoes('active');
    await openUrl(`com.finnri.app://?captureFile=${encodeURIComponent('file:///w1.m4a')}`);
    expect(events.filter((e) => e.includes('reads'))).toEqual([]);

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(events.filter((e) => e.includes('reads'))).toEqual(['Home reads file:///w1.m4a']);
    expect(screen.getByText('home')).toBeTruthy();
  });

  it('Switch account drops what was held and goes to sign-in', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS);
    await appGoes('active');
    await openUrl('finnri://invite/split/abc');
    await fireEvent.press(screen.getByText('Switch account'));
    await settle();
    expect(locked()).toBe(false);
    expect(screen.getByText('sign in')).toBeTruthy();
    expect(useAuthStore.getState().user).toBeNull();
    expect(events).not.toContain('mount Invite abc');
  });

  it('once unlocked, links route as before', async () => {
    await openOnDetails();
    await away(RELOCK_AFTER_MS);
    await appGoes('active');
    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    await openUrl('finnri://invite/split/xyz');
    expect(events).toContain('mount Invite xyz');
  });
});

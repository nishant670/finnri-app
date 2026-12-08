/**
 * The widget hand-off against the real router: which Home is still standing
 * after the splash's `replace`, and whether it reads the recording exactly once
 * (every read costs credits). app#180 assumed `replace('/(tabs)')` remounts
 * Home; it doesn't, and nobody without a PIN got their recording read.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Stack, Tabs, router, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { routingQueue } from 'expo-router/build/global-state/routingQueue';
import { store } from 'expo-router/build/global-state/store';

import LockScreen from '@/app/lock';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useWidgetHandoff } from '@/hooks/use-widget-handoff';
import { beginLaunch, settleLaunchFor, useLaunchHandoff } from '@/lib/launch-handoff';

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
let homeCount = 0;

function Home() {
  const { captureFile, compose } = useLocalSearchParams<{ captureFile?: string; compose?: string }>();
  const [id] = useState(() => ++homeCount);
  useEffect(() => {
    events.push(`mount Home#${id}`);
    return () => {
      events.push(`unmount Home#${id}`);
    };
  }, [id]);
  const onCapture = useCallback((uri: string) => events.push(`Home#${id} reads ${uri}`), [id]);
  const onTyping = useCallback(() => events.push(`Home#${id} opens typing`), [id]);
  useWidgetHandoff({ captureFile, compose, onCapture, onTyping });
  return <Text>home</Text>;
}

function Auth() {
  return (
    <Pressable
      onPress={() => {
        useAuthStore.getState().setAuth({ uuid: 'other', is_guest: false, username: 'B' }, 'token-b');
        router.replace('/(tabs)');
      }}>
      <Text>Sign in</Text>
    </Pressable>
  );
}

const RootLayout = () => <Stack screenOptions={{ headerShown: false }} />;
const TabsLayout = () => <Tabs />;
const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Home,
  lock: LockScreen,
  auth: Auth,
};

/** Lets the router's queued navigation run, the way its effect does in the app. */
const settle = async () => {
  await act(async () => {
    routingQueue.run(store.navigationRef as never);
  });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
};

/** A cold start: the root mounts, Home mounts under the splash with `url`. */
const coldStart = async (url: string, { pin }: { pin: boolean }) => {
  useAuthStore.setState({
    user: { uuid: 'me', is_guest: false, username: 'A', has_pin: pin },
    token: 'token-a',
  });
  beginLaunch();
  // Testing Library 14 renders asynchronously; unawaited, the next test's render is lost.
  await renderRouter(routes, { initialUrl: url });
};

/** What `app/_layout.tsx` does when the splash finishes. */
const finishSplash = async (initialRoute: '/(tabs)' | '/lock') => {
  await act(async () => {
    settleLaunchFor(initialRoute);
    router.replace(initialRoute);
  });
  await settle();
};

/** The widget firing into the running app (a new intent to the live activity). */
const warmWidget = async (query: string) => {
  await act(async () => {
    router.navigate(`/?${query}` as never);
  });
  await settle();
};

const reads = () => events.filter((e) => e.includes(' reads ') || e.includes('opens typing'));

beforeEach(() => {
  events = [];
  homeCount = 0;
  useLaunchHandoff.setState({
    settled: false,
    captureUri: null,
    lastCaptureUri: null,
    typingRequested: false,
  });
});

describe('widget hand-off across the launch', () => {
  it('no PIN, cold start: the Home under the splash stays and reads once', async () => {
    await coldStart('/?captureFile=file1', { pin: false });
    expect(reads()).toEqual([]); // nothing before the splash decides
    await finishSplash('/(tabs)');
    expect(events).not.toContain('unmount Home#1');
    expect(reads()).toEqual(['Home#1 reads file1']);

    await warmWidget('captureFile=file2');
    expect(reads()).toEqual(['Home#1 reads file1', 'Home#1 reads file2']);
  });

  it('no PIN, cold start from the keyboard button opens typing once', async () => {
    await coldStart('/?compose=type', { pin: false });
    await finishSplash('/(tabs)');
    expect(reads()).toEqual(['Home#1 opens typing']);
  });

  it('PIN, cold start: nothing is read under the splash, once after unlock', async () => {
    await coldStart('/?captureFile=file1', { pin: true });
    await finishSplash('/lock');
    expect(events).toContain('unmount Home#1');
    expect(reads()).toEqual([]);

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(reads()).toEqual(['Home#2 reads file1']);

    await warmWidget('captureFile=file2');
    expect(reads()).toEqual(['Home#2 reads file1', 'Home#2 reads file2']);
  });

  it('PIN, Switch account: the recording is dropped, never read under the next account', async () => {
    await coldStart('/?captureFile=file1', { pin: true });
    await finishSplash('/lock');

    await fireEvent.press(screen.getByText('Switch account'));
    await settle();
    expect(useLaunchHandoff.getState().captureUri).toBeNull();

    await fireEvent.press(screen.getByText('Sign in'));
    await settle();
    expect(events).toContain('mount Home#2');
    expect(reads()).toEqual([]);

    // The new account's own widget use still works.
    await warmWidget('captureFile=file2');
    expect(reads()).toEqual(['Home#2 reads file2']);
  });

  it('launcher open, then a widget tap: read once', async () => {
    await coldStart('/', { pin: false });
    await finishSplash('/(tabs)');
    expect(reads()).toEqual([]);

    await warmWidget('captureFile=file1');
    expect(reads()).toEqual(['Home#1 reads file1']);
    // The same intent delivered again is not a second read.
    await warmWidget('captureFile=file1');
    expect(reads()).toEqual(['Home#1 reads file1']);
  });

  it('signing out drops a recording no Home has taken yet', async () => {
    await coldStart('/?captureFile=file1', { pin: true });
    expect(useLaunchHandoff.getState().captureUri).toBe('file1');
    await act(async () => useAuthStore.getState().clearAuth());
    expect(useLaunchHandoff.getState().captureUri).toBeNull();
  });
});

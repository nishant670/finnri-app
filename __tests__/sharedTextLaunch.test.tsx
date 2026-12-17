/**
 * "Share → Finnri" for a bank text, against the real router and link gate.
 *
 * `FinnriShareActivity` keeps the text on the phone and opens
 * `<package>://sms-inbox`. That link must go through the launch gate like any
 * other: never opened under the splash or over the PIN screen, opened once
 * the gate is passed, and the text taken exactly once by the inbox. app#180 is
 * the warning: the no-PIN cold start keeps the Home under the splash, so a
 * link routed under the splash is lost unless it is held.
 */
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, Text } from 'react-native';
import { Stack, Tabs, router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { routingQueue } from 'expo-router/build/global-state/routingQueue';
import { store } from 'expo-router/build/global-state/store';

import * as nativeIntent from '@/app/+native-intent';
import LockScreen from '@/app/lock';
import { useAuthStore } from '@/hooks/use-auth-store';
import { beginLaunch, settleLaunchFor, useLaunchHandoff } from '@/lib/launch-handoff';
import { markAppLaunching, markAppOpen, openAfterLaunch } from '@/lib/push-tap';
import { takeSharedText } from '@/lib/shared-text';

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

/** The native side: `FinnriShareActivity` writes, `takeSharedText` reads once. */
let mockWaiting: { text: string; at: number } | null = null;
// Sign-out and a signed-out launch drop the waiting text through here.
jest.mock('@/lib/shared-text', () => ({
  ...jest.requireActual('@/lib/shared-text'),
  dropSharedText: () => {
    mockWaiting = null;
  },
}));
const fakeNative = {
  takeSharedText: () => {
    const shared = mockWaiting;
    mockWaiting = null;
    return shared;
  },
};
const SHARE_URL = 'com.finnri.app://sms-inbox';
const SWIGGY = 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26';

let events: string[] = [];
let inboxCount = 0;

function Home() {
  return <Text>home</Text>;
}

/** The inbox, reduced to what it does with a share: take it once, on mount. */
function Inbox() {
  const [id] = useState(() => ++inboxCount);
  useEffect(() => {
    events.push(`mount Inbox#${id}`);
    const text = takeSharedText(Date.now(), fakeNative);
    if (text) events.push(`Inbox#${id} adds ${text}`);
  }, [id]);
  return <Text>inbox</Text>;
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

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/index': Home,
  lock: LockScreen,
  auth: Auth,
  'sms-inbox': Inbox,
  '+native-intent': nativeIntent,
};

let urlListeners: ((event: { url: string }) => void)[] = [];
jest.spyOn(Linking, 'addEventListener').mockImplementation(((
  _type: string,
  listener: (event: { url: string }) => void
) => {
  urlListeners.push(listener);
  return {
    remove: () => {
      urlListeners = urlListeners.filter((l) => l !== listener);
    },
  };
}) as never);

const settle = async () => {
  await act(async () => {
    routingQueue.run(store.navigationRef as never);
  });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
};

/** The messages app shares a text: the activity keeps it and opens the link. */
const share = (text: string) => {
  mockWaiting = { text: mockWaiting ? `${mockWaiting.text}\n\n${text}` : text, at: Date.now() };
};

/** A share into the running app: a new intent to the live activity. */
const shareWarm = async (text: string) => {
  share(text);
  await act(async () => {
    await Promise.all(urlListeners.map((listener) => listener({ url: SHARE_URL })));
  });
  await settle();
};

/**
 * A share that starts the app. The router puts the link that starts it through
 * `redirectSystemPath` with `initial`, and mounts what that returns.
 */
const coldShare = async (
  text: string,
  { pin, signedIn = true }: { pin: boolean; signedIn?: boolean }
) => {
  share(text);
  useAuthStore.setState(
    signedIn
      ? { user: { uuid: 'me', is_guest: false, username: 'A', has_pin: pin }, token: 'token-a' }
      : { user: null, token: null }
  );
  beginLaunch();
  // The testing library takes only a path as the starting URL; `inAppPath`
  // reads `com.finnri.app://sms-inbox` as this same path.
  expect(nativeIntent.inAppPath(SHARE_URL)).toBe('/sms-inbox');
  await renderRouter(routes, { initialUrl: '/sms-inbox' });
};

/** What `app/_layout.tsx` does when the splash finishes. */
const finishSplash = async (initialRoute: '/(tabs)' | '/lock' | '/auth') => {
  await act(async () => {
    settleLaunchFor(initialRoute);
    router.replace(initialRoute);
    if (initialRoute !== '/lock')
      markAppOpen(
        openAfterLaunch({
          signedIn: Boolean(useAuthStore.getState().user),
          push: (destination) => router.push(destination),
          replace: (destination) => router.replace(destination),
        })
      );
  });
  await settle();
};

const adds = () => events.filter((e) => e.includes(' adds '));

beforeEach(() => {
  events = [];
  inboxCount = 0;
  mockWaiting = null;
  markAppLaunching();
  useLaunchHandoff.setState({
    settled: false,
    captureUri: null,
    lastCaptureUri: null,
    typingRequested: false,
  });
});

describe('a bank text shared to Finnri', () => {
  it('no PIN, cold start: nothing under the splash, the inbox opens after it and adds once', async () => {
    await coldShare(SWIGGY, { pin: false });
    expect(screen.getByText('home')).toBeTruthy();
    expect(events).toEqual([]);

    await finishSplash('/(tabs)');
    expect(screen.getByText('inbox')).toBeTruthy();
    expect(adds()).toEqual([`Inbox#1 adds ${SWIGGY}`]);
    expect(mockWaiting).toBeNull();
  });

  it('PIN, cold start: the inbox waits behind the PIN screen, then adds once', async () => {
    await coldShare(SWIGGY, { pin: true });
    await finishSplash('/lock');
    expect(screen.getByText('Unlock')).toBeTruthy();
    expect(events).toEqual([]);

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(screen.getByText('inbox')).toBeTruthy();
    expect(adds()).toEqual([`Inbox#1 adds ${SWIGGY}`]);
  });

  it('a share while the PIN screen is up opens nothing until unlock', async () => {
    useAuthStore.setState({
      user: { uuid: 'me', is_guest: false, username: 'A', has_pin: true },
      token: 'token-a',
    });
    beginLaunch();
    await renderRouter(routes, { initialUrl: '/' });
    await finishSplash('/lock');

    await shareWarm(SWIGGY);
    expect(screen.queryByText('inbox')).toBeNull();
    expect(screen.getByText('Unlock')).toBeTruthy();
    // Not mistaken for a widget link either.
    expect(useLaunchHandoff.getState().captureUri).toBeNull();
    expect(events).toEqual([]);

    await fireEvent.press(screen.getByText('Unlock'));
    await settle();
    expect(adds()).toEqual([`Inbox#1 adds ${SWIGGY}`]);
  });

  it('a share on the PIN screen, then Switch account: the inbox never opens', async () => {
    useAuthStore.setState({
      user: { uuid: 'me', is_guest: false, username: 'A', has_pin: true },
      token: 'token-a',
    });
    beginLaunch();
    await renderRouter(routes, { initialUrl: '/' });
    await finishSplash('/lock');
    await shareWarm(SWIGGY);

    await fireEvent.press(screen.getByText('Switch account'));
    await settle();
    await fireEvent.press(screen.getByText('Sign in'));
    await settle();
    expect(events).toEqual([]);
    // Signing out dropped the text itself, not just its link.
    expect(mockWaiting).toBeNull();
  });

  it('signed out, cold start: nothing opens, and the text is dropped before anyone signs in', async () => {
    await coldShare(SWIGGY, { pin: false, signedIn: false });
    await finishSplash('/auth');
    expect(screen.getByText('Sign in')).toBeTruthy();
    expect(events).toEqual([]);
    expect(mockWaiting).toBeNull();

    await fireEvent.press(screen.getByText('Sign in'));
    await settle();
    expect(events).toEqual([]);
  });

  it('once open, a share opens the inbox, and another reuses the same inbox screen', async () => {
    useAuthStore.setState({
      user: { uuid: 'me', is_guest: false, username: 'A', has_pin: false },
      token: 'token-a',
    });
    beginLaunch();
    await renderRouter(routes, { initialUrl: '/' });
    await finishSplash('/(tabs)');

    await shareWarm(SWIGGY);
    expect(screen.getByText('inbox')).toBeTruthy();
    expect(adds()).toEqual([`Inbox#1 adds ${SWIGGY}`]);

    // The screen showing is reused, not stacked: one inbox, never two at once.
    await shareWarm('second');
    expect(events.filter((e) => e.startsWith('mount'))).toEqual(['mount Inbox#1']);
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { analyticsScreen } from '@/lib/analytics-screens';
import { startInstallAnalytics, queueInstallOnboardingCompleted } from '@/lib/install-analytics';
import { acquisitionFromReferrer } from '@/lib/install-referrer-invite';

const mockInstallID = '12345678-1234-4abc-8abc-1234567890ab';

jest.mock('expo-crypto', () => ({ randomUUID: () => mockInstallID }));
jest.mock('expo-application', () => ({
  getInstallReferrerAsync: async () => 'utm_source=PLAY_LISTING&utm_medium=organic&invite=private_invite_value',
  getInstallationTimeAsync: async () => new Date(0),
  getLastUpdateTimeAsync: async () => new Date(0),
}));

it('sends install steps before sign-in without including the invite or a session', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await AsyncStorage.clear();
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }));
  const stop = startInstallAnalytics();
  try {
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await queueInstallOnboardingCompleted();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { install_id: mockInstallID, event: 'app_opened', utm_source: 'play_listing', utm_medium: 'organic' },
      { install_id: mockInstallID, event: 'onboarding_completed', utm_source: 'play_listing', utm_medium: 'organic' },
    ]);
    for (const [, init] of fetch.mock.calls) {
      expect(new Headers(init?.headers).get('Authorization')).toBeNull();
    }
  } finally {
    stop();
    jest.restoreAllMocks();
  }
});

it('maps approved acquisition and screen labels without route IDs or personal text', () => {
  expect(acquisitionFromReferrer('invite=private_invite_value&utm_campaign=account%40example.com')).toEqual({
    utm_source: 'split_invite',
  });
  expect(acquisitionFromReferrer('utm_source=Search&utm_campaign=december-leaks&utm_content=ignored')).toEqual({
    utm_source: 'search', utm_campaign: 'december-leaks',
  });
  expect(analyticsScreen('/split')).toBe('splits');
  expect(analyticsScreen('/entry/private-id')).toBeUndefined();
  expect(analyticsScreen('/invite/split/private-token')).toBeUndefined();
});

/**
 * BUG-13: a guest who signed in to a Google account already on Finnri landed in
 * that account with their guest entries gone from view, and nothing said why.
 */
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import AuthFlow from '@/app/auth';
import { useAuthStore } from '@/hooks/use-auth-store';
import { loginWithGoogle, logoutSession } from '@/lib/auth';
import { loadTransactionPage } from '@/lib/transactions';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({ mode: 'link' }),
}));
jest.mock('expo-auth-session', () => ({
  loadAsync: jest.fn(async () => ({
    codeVerifier: 'v',
    promptAsync: async () => ({ type: 'success', params: { code: 'c' } }),
  })),
  exchangeCodeAsync: jest.fn(async () => ({ idToken: 'id' })),
  makeRedirectUri: () => 'x:/y',
  ResponseType: { Code: 'code' },
  Prompt: { SelectAccount: 'select_account' },
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  loginWithGoogle: jest.fn(),
  logoutSession: jest.fn(async () => undefined),
}));
jest.mock('@/lib/transactions', () => ({
  ...jest.requireActual('@/lib/transactions'),
  loadTransactionPage: jest.fn(),
}));
jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'device'),
  getGuestSecret: jest.fn(async () => 'secret'),
}));

const mockChoose = jest.fn();
jest.mock('@/components/ui/AppDialogProvider', () => ({ useAppDialog: () => ({ choose: mockChoose }) }));

const signInAsGuest = async (returned: string, entries: number) => {
  process.env.EXPO_PUBLIC_GOOGLE_MOBILE_CLIENT_ID = '1-a.apps.googleusercontent.com';
  useAuthStore.setState({ token: 'guest-token', user: { uuid: 'guest', is_guest: true, username: 'Guest' } });
  jest.mocked(loginWithGoogle).mockResolvedValue({
    user: { uuid: returned, is_guest: false, username: 'Asha' },
    token: 'account-token',
  } as never);
  jest.mocked(loadTransactionPage).mockResolvedValue({ transactions: [], categoryCounts: {}, total: entries });
  const screen = await render(<AuthFlow />);
  await fireEvent.press(await screen.findByTestId('welcome-google'));
  await waitFor(() => expect(loginWithGoogle).toHaveBeenCalled());
  return screen;
};

beforeEach(() => jest.clearAllMocks());

it('asks before leaving a guest’s entries, and opens the account on yes', async () => {
  // Still the guest until they answer.
  mockChoose.mockImplementation(async () => {
    expect(useAuthStore.getState().token).toBe('guest-token');
    return 'primary';
  });
  await signInAsGuest('account', 12);
  await waitFor(() => expect(useAuthStore.getState().token).toBe('account-token'));
  expect(mockChoose).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'You already have a Finnri account',
      message: expect.stringContaining('The 12 entries you added as a guest'),
    })
  );
  expect(logoutSession).not.toHaveBeenCalled();
});

it.each(['secondary', null])('stays a guest on %s, and ends the session it did not use', async (choice) => {
  mockChoose.mockResolvedValue(choice);
  await signInAsGuest('account', 12);
  await waitFor(() => expect(logoutSession).toHaveBeenCalledWith('account-token'));
  expect(useAuthStore.getState()).toMatchObject({ token: 'guest-token', user: { uuid: 'guest' } });
});

it.each([
  ['with no entries', 'account', 0],
  ['whose entries came along', 'guest', 12],
])('says nothing to a guest %s', async (_, returned, entries) => {
  await signInAsGuest(returned, entries);
  await waitFor(() => expect(useAuthStore.getState().token).toBe('account-token'));
  expect(mockChoose).not.toHaveBeenCalled();
});

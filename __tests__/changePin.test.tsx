import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import ChangePinScreen from '@/app/change-pin';
import { useAuthStore } from '@/hooks/use-auth-store';

const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

const mockCheck = jest.fn();
const mockSave = jest.fn(async (..._args: unknown[]) => undefined);
const mockDelete = jest.fn(async (..._args: unknown[]) => undefined);
jest.mock('@/lib/security', () => ({
  ...jest.requireActual('@/lib/security'),
  checkLocalSecurityPin: (...args: unknown[]) => mockCheck(...args),
  saveLocalSecurityPin: (...args: unknown[]) => mockSave(...args),
  deleteLocalSecurityPin: (...args: unknown[]) => mockDelete(...args),
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn().mockResolvedValue(true),
  isEnrolledAsync: jest.fn().mockResolvedValue(true),
  authenticateAsync: jest.fn().mockResolvedValue({ success: true }),
}));

const signIn = (locks: { has_pin?: boolean; biometrics_enabled?: boolean }) =>
  useAuthStore.setState({
    token: 't',
    user: { uuid: 'u1', is_guest: false, username: 'Asha', ...locks },
  });

type Screen = Awaited<ReturnType<typeof render>>;
const type = async (screen: Screen, pin: string) => {
  for (const digit of pin) await fireEvent.press(screen.getByRole('button', { name: digit }));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockCheck.mockImplementation(async (_uuid: string, pin: string) => (pin === '2580' ? 'correct' : 'wrong'));
});

// BUG-12: anyone holding an unlocked phone could set a PIN of their own.
it('asks for the current PIN before a new one, and a wrong PIN goes no further', async () => {
  signIn({ has_pin: true });
  const screen = await render(<ChangePinScreen />);

  expect(screen.getByText('Enter your current PIN first')).toBeTruthy();
  expect(screen.queryByText('Create your PIN')).toBeNull();

  await type(screen, '1111');
  expect(await screen.findByText('Incorrect PIN.')).toBeTruthy();
  expect(screen.queryByText('Create your PIN')).toBeNull();

  await type(screen, '2580');
  expect(await screen.findByText('Create your PIN')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

it('goes straight to a new PIN when no lock is on', async () => {
  signIn({ has_pin: false });
  const screen = await render(<ChangePinScreen />);
  expect(screen.getByText('Create your PIN')).toBeTruthy();
});

it('keeps the lock on until the PIN is right, then turns it off', async () => {
  mockParams = { turnOff: 'pin' };
  signIn({ has_pin: true });
  const screen = await render(<ChangePinScreen />);
  expect(screen.getByText('Turn off app lock')).toBeTruthy();

  await type(screen, '1111');
  await screen.findByText('Incorrect PIN.');
  expect(mockDelete).not.toHaveBeenCalled();
  expect(useAuthStore.getState().user?.has_pin).toBe(true);

  await type(screen, '2580');
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(mockDelete).toHaveBeenCalledWith('u1');
  expect(useAuthStore.getState().user?.has_pin).toBe(false);
  expect(screen.queryByText('Create your PIN')).toBeNull();
});

it('takes the fingerprint too, and asks for it when it is the only lock', async () => {
  mockParams = { turnOff: 'biometrics' };
  signIn({ biometrics_enabled: true });
  const screen = await render(<ChangePinScreen />);
  expect(useAuthStore.getState().user?.biometrics_enabled).toBe(true);

  await fireEvent.press(screen.getByRole('button', { name: 'Login with Biometrics' }));
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(useAuthStore.getState().user?.biometrics_enabled).toBe(false);
});

it('cancels without changing anything', async () => {
  mockParams = { turnOff: 'pin' };
  signIn({ has_pin: true });
  const screen = await render(<ChangePinScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(mockBack).toHaveBeenCalled();
  expect(mockDelete).not.toHaveBeenCalled();
});

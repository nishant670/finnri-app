import { act, renderHook } from '@testing-library/react-native';

import { usePinUnlock } from '@/hooks/use-pin-unlock';

const mockCheck = jest.fn();
const mockLogin = jest.fn();
jest.mock('@/lib/security', () => ({
  checkLocalSecurityPin: (...args: unknown[]) => mockCheck(...args),
  saveLocalSecurityPin: jest.fn(),
}));
jest.mock('@/lib/device', () => ({ getDeviceId: jest.fn(async () => 'device') }));
jest.mock('@/lib/auth', () => ({
  loginUser: (...args: unknown[]) => mockLogin(...args),
}));
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: () => ({ user: { uuid: 'u1', email: 'asha@example.com' }, setAuth: jest.fn() }),
}));

it("doesn't ask the server about a PIN this phone couldn't read", async () => {
  mockCheck.mockResolvedValue('unreadable');
  const onUnlocked = jest.fn();
  const { result } = await renderHook(() => usePinUnlock({ onUnlocked, onNoUser: jest.fn() }));
  await act(async () => result.current.handleUnlock('4821'));
  // The server never heard of a PIN set in the app, and wrong tries lock the login.
  expect(mockLogin).not.toHaveBeenCalled();
  expect(onUnlocked).not.toHaveBeenCalled();
  expect(result.current.error).toContain("couldn't read your saved PIN");
});

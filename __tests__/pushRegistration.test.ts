import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { createElement } from 'react';
import { Platform } from 'react-native';

import { PushPermissionCard } from '@/components/notifications/PushPermissionCard';
import { track } from '@/lib/analytics';
import { registerForPushNotifications } from '@/lib/push-notifications';

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'session' }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

const mockChannel = jest.fn().mockResolvedValue(null);
const mockGetPermissions = jest.fn();
const mockRequestPermissions = jest.fn();
const mockToken = jest.fn();

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: (...args: unknown[]) => mockChannel(...args),
  getPermissionsAsync: () => mockGetPermissions(),
  requestPermissionsAsync: () => mockRequestPermissions(),
  getExpoPushTokenAsync: (...args: unknown[]) => mockToken(...args),
}));

// Exactly what expo-constants gives a release build: there is no `isDevice`.
// Gating on it stopped every phone from registering, and a mock that supplied
// it hid that.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: null, easConfig: { projectId: 'project' } },
}));

describe('registerForPushNotifications', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    fetchMock.mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    mockToken.mockResolvedValue({ data: 'ExponentPushToken[abc]' });
  });

  afterEach(() => jest.restoreAllMocks());

  it('creates the categories, asks, and registers the phone', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'undetermined' });
    mockRequestPermissions.mockResolvedValue({ status: 'granted' });

    await expect(registerForPushNotifications('session')).resolves.toBe('ExponentPushToken[abc]');

    expect(mockChannel.mock.calls.map(([id]) => id)).toEqual(['autopay', 'reminders', 'splits', 'updates', 'tips']);
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('notification_permission', 'granted');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/v1/push-devices'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('checks permission without asking during session startup', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'undetermined' });
    await expect(registerForPushNotifications('session', { requestPermission: false })).resolves.toBeNull();
    expect(mockRequestPermissions).not.toHaveBeenCalled();
    expect(mockToken).not.toHaveBeenCalled();

    mockGetPermissions.mockResolvedValue({ status: 'granted' });
    await expect(registerForPushNotifications('session', { requestPermission: false })).resolves.toBe('ExponentPushToken[abc]');
    expect(mockRequestPermissions).not.toHaveBeenCalled();
  });

  it('keeps startup quiet and tracks one prompt from the permission card', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    mockRequestPermissions.mockImplementation(async () => {
      const granted = { status: 'granted' };
      mockGetPermissions.mockResolvedValue(granted);
      return granted;
    });

    await expect(registerForPushNotifications('session', { requestPermission: false })).resolves.toBeNull();
    expect(mockRequestPermissions).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();

    const screen = await render(createElement(PushPermissionCard, {}));
    await fireEvent.press(await screen.findByTestId('push-permission-turn-on'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('notification_permission', 'granted');
  });

  it('stops without a token when permission is refused', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'denied' });
    mockRequestPermissions.mockResolvedValue({ status: 'denied' });

    await expect(registerForPushNotifications('session')).resolves.toBeNull();

    expect(mockChannel).toHaveBeenCalled();
    expect(mockToken).not.toHaveBeenCalled();
  });
});

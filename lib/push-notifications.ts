import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { track } from './analytics';
import { rememberRegisteredPushToken } from './push-device';
import { API_BASE_URL } from './transactions';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/**
 * One row each in the phone's notification settings, so someone can silence
 * budget alerts and keep their settle-up requests. The API picks the id for
 * each push (`pushChannelFor` in push_delivery.go); keep the two lists in step.
 */
const ANDROID_CHANNELS = [
  { id: 'autopay', name: 'Autopay reviews' },
  { id: 'reminders', name: 'Bills and reminders' },
  { id: 'splits', name: 'Splits' },
  { id: 'updates', name: 'Budgets and updates' },
  // First-week tips (B3): their own channel, so system settings can mute them alone.
  { id: 'tips', name: 'First-week tips' },
];

export const registerForPushNotifications = async (
  authToken: string,
  { requestPermission = true }: { requestPermission?: boolean } = {},
) => {
  if (Platform.OS === 'web') return null;
  if (Platform.OS === 'android') {
    // Before the permission request: Android 13 only shows its prompt once the
    // app has a channel.
    await Promise.all(
      ANDROID_CHANNELS.map(({ id, name }) =>
        Notifications.setNotificationChannelAsync(id, {
          name,
          importance: Notifications.AndroidImportance.HIGH,
        })
      )
    );
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.status !== 'granted' && !requestPermission) return null;
  const permission = current.status === 'granted' ? current : await requestPushPermission();
  if (permission.status !== 'granted') return null;
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  const token = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
  const response = await fetch(`${API_BASE_URL}/v1/push-devices`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, platform: Platform.OS }),
  });
  if (!response.ok) return null;
  rememberRegisteredPushToken(token);
  return token;
};

/** `can_ask` shows Android's prompt; after two refusals only Settings can change it. */
export type PushPermission = 'granted' | 'can_ask' | 'blocked';

export const readPushPermission = async (): Promise<PushPermission> => {
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return 'granted';
  return current.canAskAgain ? 'can_ask' : 'blocked';
};

const requestPushPermission = async () => {
  const result = await Notifications.requestPermissionsAsync();
  track('notification_permission', result.status === 'granted' ? 'granted' : result.canAskAgain ? 'can_ask' : 'blocked');
  return result;
};

export const askPushPermission = async () => {
  await requestPushPermission();
};

/** The tap that launched the app, which a listener attached later can miss. */
export const takeLaunchPushResponse = () => {
  const response = Notifications.getLastNotificationResponse();
  if (response) Notifications.clearLastNotificationResponse();
  return response;
};

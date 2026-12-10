import AsyncStorage from '@react-native-async-storage/async-storage';
import { getInstallationTimeAsync, getLastUpdateTimeAsync } from 'expo-application';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';

import { fetchWithRetry } from './api-retry';
import { acquisitionFromReferrer, readInstallReferrer } from './install-referrer-invite';
import { API_BASE_URL } from './transactions';

const STORAGE_KEY = 'finnri_install_analytics';
const UPGRADE_THRESHOLD_MS = 60_000;

type InstallState = {
  id: string;
  attribution: ReturnType<typeof acquisitionFromReferrer>;
  openedSent: boolean;
  onboardingPending: boolean;
};

let started = false;
let sending = false;
let storedInstall: Promise<InstallState | null> | undefined;
let retryAfter = 0;

const save = (state: InstallState) => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));

async function loadInstall(): Promise<InstallState | null> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null;
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  if (stored) return JSON.parse(stored) as InstallState;

  // An existing Android install that upgraded to a build with these events
  // should not show up as a fresh install in the conversion denominator.
  if (Platform.OS === 'android') {
    const [installed, updated] = await Promise.all([
      getInstallationTimeAsync(),
      getLastUpdateTimeAsync(),
    ]).catch(() => [null, null]);
    if (installed && updated && updated.getTime() - installed.getTime() > UPGRADE_THRESHOLD_MS) {
      return null;
    }
  }
  const referrer = await readInstallReferrer().catch(() => null);
  const state = {
    id: randomUUID(), attribution: acquisitionFromReferrer(referrer),
    openedSent: false, onboardingPending: false,
  };
  await save(state);
  return state;
}

export function startInstallAnalytics() {
  started = true;
  storedInstall ??= loadInstall().catch(() => null);
  void flushInstallAnalytics();
  return () => { started = false; };
}

export async function currentAnalyticsInstallID(): Promise<string | undefined> {
  return started ? (await storedInstall)?.id : undefined;
}

export async function queueInstallOnboardingCompleted(): Promise<void> {
  if (!started) return;
  const state = await storedInstall;
  if (!state) return;
  state.onboardingPending = true;
  await save(state).catch(() => undefined);
  void flushInstallAnalytics();
}

async function sendInstallEvent(state: InstallState, event: 'app_opened' | 'onboarding_completed') {
  const response = await fetchWithRetry(fetch, `${API_BASE_URL}/v1/analytics/install-events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ install_id: state.id, event, ...state.attribution }),
  });
  if (response.status === 404 || response.status === 501) {
    // Older servers keep handling the signed-in queue while this queue waits.
    retryAfter = Date.now() + 30 * 60_000;
  }
  return response.ok;
}

export async function flushInstallAnalytics(): Promise<void> {
  if (!started || sending || Date.now() < retryAfter) return;
  sending = true;
  try {
    const state = await storedInstall;
    if (!state) return;
    if (!state.openedSent) {
      if (!(await sendInstallEvent(state, 'app_opened'))) return;
      state.openedSent = true;
      await save(state);
    }
    if (state.onboardingPending && await sendInstallEvent(state, 'onboarding_completed')) {
      state.onboardingPending = false;
      await save(state);
    }
  } catch {
    // Offline or storage unavailable. The app's analytics timer tries again.
  } finally {
    sending = false;
  }
}

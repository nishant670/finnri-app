/**
 * B7 route A: the disclosure comes before Android's prompt, a yes reads the
 * last 30 days and opens the inbox, and the switch turns reading off.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';

import SmsAutoReadScreen from '@/app/sms-auto-read';
import { useSmsAutoReadSwitch } from '@/hooks/use-sms-auto-read-switch';

const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
}));

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (...args: unknown[]) => mockTrack(...args),
}));

jest.mock('@/hooks/use-auth-store', () => {
  const state = { token: 'test-token', user: { uuid: 'u1' } };
  return { useAuthStore: (select?: (value: typeof state) => unknown) => (select ? select(state) : state) };
});

const mockDialog = {
  confirm: jest.fn(async (_options: unknown) => true),
  alert: jest.fn(async (_options: unknown) => undefined),
};
jest.mock('@/components/ui/AppDialogProvider', () => ({ useAppDialog: () => mockDialog }));

const mockAccess = jest.fn(async () => 'granted');
const mockTurnOn = jest.fn(async (_owner: string) => ({
  status: 'read',
  summary: { added: 2, unreadable: 1, already: 0, skipped: {}, overflow: 0 },
}));
const mockTurnOff = jest.fn(async (_owner: string) => undefined);
jest.mock('@/lib/sms-auto-read', () => ({
  ...jest.requireActual('@/lib/sms-auto-read'),
  smsAutoReadAvailable: () => true,
  requestSmsAccess: () => mockAccess(),
  turnOnAutoRead: (owner: string) => mockTurnOn(owner),
  turnOffAutoRead: (owner: string) => mockTurnOff(owner),
}));

const flush = () => act(async () => {});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

describe('the disclosure screen', () => {
  it('says what is read, that texts stay on the phone and how to turn it off, before any prompt', async () => {
    const screen = await render(<SmsAutoReadScreen />);
    await flush();
    screen.getByText('What Finnri reads');
    screen.getByText('Your texts stay on your phone');
    screen.getByText('Turn it off any time');
    expect(mockAccess).not.toHaveBeenCalled();
  });

  it('asks Android after "Allow", reads the last 30 days and opens the inbox', async () => {
    const screen = await render(<SmsAutoReadScreen />);
    await fireEvent.press(screen.getByText('Allow and read bank texts'));
    await flush();
    expect(mockAccess).toHaveBeenCalledTimes(1);
    expect(mockTurnOn).toHaveBeenCalledWith('u1');
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/sms-inbox',
      params: { from: 'auto_read', read: '3' },
    });
    expect(mockTrack).toHaveBeenCalledWith('sms_auto_read', 'on');
  });

  it('turns nothing on when Android says no', async () => {
    mockAccess.mockResolvedValueOnce('denied');
    const screen = await render(<SmsAutoReadScreen />);
    await fireEvent.press(screen.getByText('Allow and read bank texts'));
    await flush();
    expect(mockTurnOn).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledWith('sms_auto_read', 'denied');
  });

  it("sends a blocked permission to Android's settings, on the person's OK", async () => {
    mockAccess.mockResolvedValueOnce('blocked');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const screen = await render(<SmsAutoReadScreen />);
    await fireEvent.press(screen.getByText('Allow and read bank texts'));
    await flush();
    expect(mockDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'SMS access is off for Finnri' })
    );
    expect(openSettings).toHaveBeenCalled();
    expect(mockTurnOn).not.toHaveBeenCalled();
  });

  it('"Not now" leaves without asking Android', async () => {
    const screen = await render(<SmsAutoReadScreen />);
    await fireEvent.press(screen.getByText('Not now'));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockAccess).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  let current: ReturnType<typeof useSmsAutoReadSwitch> | null = null;
  const Probe = () => {
    current = useSmsAutoReadSwitch();
    return null;
  };

  it('turns on through the disclosure, never straight to the prompt', async () => {
    await render(<Probe />);
    await flush();
    expect(current?.available).toBe(true);
    await act(async () => current!.setOn(true));
    expect(mockRouter.push).toHaveBeenCalledWith('/sms-auto-read');
    expect(mockAccess).not.toHaveBeenCalled();
  });

  it('asks before turning off, because it deletes the texts waiting', async () => {
    await render(<Probe />);
    await flush();
    mockDialog.confirm.mockResolvedValueOnce(false);
    await act(async () => current!.setOn(false));
    expect(mockTurnOff).not.toHaveBeenCalled();
    await act(async () => current!.setOn(false));
    expect(mockTurnOff).toHaveBeenCalledWith('u1');
    expect(mockTrack).toHaveBeenCalledWith('sms_auto_read', 'off');
  });
});

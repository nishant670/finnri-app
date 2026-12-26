/**
 * Android can't say whether a reminder went out, so Finnri asks on the way
 * back (owner's choice, 23 Dec 2026).
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Platform, Share, type AppStateStatus } from 'react-native';

import { AppToastHost } from '@/components/ui/AppToastHost';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useRemindFriend } from '@/hooks/use-remind-friend';
import { unlockApp, useAppRelock } from '@/lib/app-relock';
import { clearAppToast, useAppToast } from '@/lib/app-toast';
import { SENT_QUESTION_MS } from '@/lib/ask-sent';
import * as splitShare from '@/lib/split-share';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: jest.fn() }),
}));

const QUESTION = 'Sent the reminder?';
const friend = { id: 7, name: 'Rahul Sharma' };
const user = { uuid: 'u', is_guest: false, username: 'N', upi_id: 'n@okhdfc' };

let listeners: ((state: AppStateStatus) => void)[] = [];
const go = (state: AppStateStatus) =>
  act(async () => {
    AppState.currentState = state;
    [...listeners].forEach((listener) => listener(state));
    await jest.advanceTimersByTimeAsync(1);
  });
const leaveAndReturn = async () => {
  await go('background');
  await go('active');
};

describe('"Sent the reminder?"', () => {
  let reminded: jest.SpyInstance;
  let share: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    listeners = [];
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: never) => {
      listeners.push(listener);
      return { remove: () => (listeners = listeners.filter((each) => each !== listener)) };
    }) as never);
    jest.replaceProperty(Platform, 'OS', 'android');
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    jest.spyOn(splitShare, 'fetchShareLink').mockResolvedValue({ token: 'tok' } as never);
    reminded = jest.spyOn(splitShare, 'markFriendReminded').mockResolvedValue();
    useAuthStore.setState({ token: 't', user } as never);
    clearAppToast();
  });
  afterEach(async () => {
    await act(async () => {
      clearAppToast();
      unlockApp();
    });
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  let send: ReturnType<typeof useRemindFriend>;
  const Screen = () => {
    send = useRemindFriend();
    return <AppToastHost />;
  };
  const remind = async () => {
    await render(<Screen />);
    await act(() => send(friend, 850));
  };

  it('waits for the return, and only Yes counts it', async () => {
    await remind();
    expect(screen.queryByText(QUESTION)).toBeNull();
    await leaveAndReturn();
    expect(screen.getByText(QUESTION)).toBeTruthy();
    expect(reminded).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText(`Yes: ${QUESTION}`));
    expect(reminded).toHaveBeenCalledTimes(1);
    expect(reminded).toHaveBeenCalledWith('t', 7);
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it('counts nothing when it is ignored, and is asked once', async () => {
    await remind();
    await leaveAndReturn();
    await act(() => jest.advanceTimersByTimeAsync(SENT_QUESTION_MS - 500));
    expect(screen.getByText(QUESTION)).toBeTruthy();
    await act(() => jest.advanceTimersByTimeAsync(3000));
    expect(screen.queryByText(QUESTION)).toBeNull();
    await leaveAndReturn();
    expect(useAppToast.getState().toast).toBeNull();
    expect(reminded).not.toHaveBeenCalled();
  });

  it('asks when Finnri was already behind the share sheet as it answered', async () => {
    share.mockImplementation(async () => {
      AppState.currentState = 'background';
      return { action: 'sharedAction' };
    });
    await remind();
    await go('active');
    expect(useAppToast.getState().toast?.message).toBe(QUESTION);
  });

  it('asks about the last friend only when two were reminded', async () => {
    await remind();
    await act(() => send({ id: 8, name: 'Asha' }, 200));
    await leaveAndReturn();
    await fireEvent.press(screen.getByLabelText(`Yes: ${QUESTION}`));
    expect(reminded.mock.calls).toEqual([['t', 8]]);
  });

  it('waits behind the PIN', async () => {
    await remind();
    await go('background');
    useAppRelock.setState({ locked: true });
    await go('active');
    expect(useAppToast.getState().toast).toBeNull();
    await act(async () => {
      unlockApp();
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(useAppToast.getState().toast?.message).toBe(QUESTION);
  });

  it('asks nobody else, and nothing when the sheet would not open', async () => {
    await remind();
    await go('background');
    useAuthStore.setState({ token: 'other', user } as never);
    await go('active');
    expect(useAppToast.getState().toast).toBeNull();

    share.mockRejectedValue(new Error('no share sheet'));
    await remind();
    await leaveAndReturn();
    expect(useAppToast.getState().toast).toBeNull();
  });

  it('never asks on iPhone, which reports it', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await remind();
    expect(reminded).toHaveBeenCalledWith('t', 7);
    await leaveAndReturn();
    expect(useAppToast.getState().toast).toBeNull();
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Share } from 'react-native';

import { FriendRemindersRow } from '@/components/split/FriendRemindersRow';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useRemindFriend } from '@/hooks/use-remind-friend';
import { needsYou } from '@/lib/notification-jobs';
import { notificationDestination, notificationKind, splitFriendLink } from '@/lib/notification-kinds';
import type { AppNotification } from '@/lib/notifications';
import { friendRemindersLine, remindAmountForNudge } from '@/lib/split-share';

/** SPL-AUTOREMIND: ../docs/split-autoremind/PLAN_2026-12-19.md. */

const mockAlert = jest.fn();
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: jest.fn(), alert: mockAlert }),
}));
jest.mock('@/lib/haptics', () => ({ haptics: { toggle: jest.fn(), select: jest.fn() } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));

const notification = (overrides: Partial<AppNotification>): AppNotification => ({
  id: 1,
  user_id: 1,
  type: 'split.reminder.friendly',
  title: 'Splits with Nishant',
  body: '₹850 from your shared expenses is still open. Settle up whenever it suits you.',
  action_url: '/split/friends/7',
  read_at: null,
  created_at: '2026-12-19T08:00:00Z',
  updated_at: '2026-12-19T08:00:00Z',
  ...overrides,
});

const jsonResponse = (body: unknown, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as Response);

describe('reminder notifications', () => {
  it('opens the friend for a friendly reminder, and Remind for the nudge', () => {
    expect(notificationDestination(notification({}))).toEqual({
      pathname: '/(tabs)/split',
      params: { friendId: '7' },
    });
    expect(
      notificationDestination(
        notification({ type: 'split.reminder.nudge', action_url: '/split/friends/12/remind' })
      )
    ).toEqual({ pathname: '/(tabs)/split', params: { friendId: '12', remind: '1' } });
    // A friend with no row for the owner: Splits itself.
    expect(notificationDestination(notification({ action_url: '/split' }))).toBe('/(tabs)/split');
  });

  it('reads both link shapes and nothing else', () => {
    expect(splitFriendLink('finnri://split/friends/3')).toEqual({ friendId: '3', remind: false });
    expect(splitFriendLink('/split/friends/3/remind')).toEqual({ friendId: '3', remind: true });
    expect(splitFriendLink('/split/friends/x')).toBeNull();
    expect(splitFriendLink('/split/groups/3')).toBeNull();
  });

  it('has a kind for each, and only the nudge asks the user to act', () => {
    expect(notificationKind('split.reminder.friendly').action).toBe('Open Splits');
    expect(notificationKind('split.reminder.nudge').action).toBe('Send reminder');
    expect(needsYou(notification({ type: 'split.reminder.nudge' }))).toBe(true);
    expect(needsYou(notification({}))).toBe(false);
  });
});

describe('the reminders switch on a friend page', () => {
  beforeEach(() => {
    mockAlert.mockReset();
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: false, username: 'N' } } as never);
  });

  it('says when Finnri reminds a friend who is on Finnri, and turns it off', async () => {
    const fetchMock = jest
      .fn()
      .mockImplementationOnce(() => jsonResponse({ auto_remind: true, on_finnri: true, reminders_to_me: true }))
      .mockImplementationOnce(() => jsonResponse({ auto_remind: false, on_finnri: true, reminders_to_me: true }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const screen = await render(<FriendRemindersRow friendId={7} friendName="Priya Shah" netBalance={850} />);
    await waitFor(() => expect(screen.getByText('Friendly reminders')).toBeTruthy());
    expect(
      screen.getByText('Finnri sends Priya a gentle reminder after 7, 14 and 28 days. Only while ₹100 or more is open.')
    ).toBeTruthy();

    await fireEvent(screen.getByLabelText('Friendly reminders'), 'valueChange', false);
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/v1\/split\/friends\/7\/reminders$/),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ auto_remind: false }) })
    );
    expect(screen.getByLabelText('Friendly reminders').props.value).toBe(false);
  });

  it('lets the person who owes turn off reminders about a friend on Finnri', async () => {
    const fetchMock = jest
      .fn()
      .mockImplementationOnce(() => jsonResponse({ auto_remind: true, on_finnri: true, reminders_to_me: true }))
      .mockImplementationOnce(() => jsonResponse({ auto_remind: true, on_finnri: true, reminders_to_me: false }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const screen = await render(<FriendRemindersRow friendId={4} friendName="Nishant" netBalance={-600} />);
    await waitFor(() => expect(screen.getByText('Reminders about Nishant')).toBeTruthy());
    await fireEvent(screen.getByLabelText('Reminders about Nishant'), 'valueChange', false);
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ body: JSON.stringify({ reminders_to_me: false }) })
    );
  });

  it('lets the owner turn reminders off under ₹100, and hides when the user owes someone not on Finnri', async () => {
    global.fetch = jest.fn(() => jsonResponse({ auto_remind: true, on_finnri: false })) as unknown as typeof fetch;
    const small = await render(<FriendRemindersRow friendId={1} friendName="Asha" netBalance={80} />);
    const owing = await render(<FriendRemindersRow friendId={1} friendName="Asha" netBalance={-500} />);
    const owingLittle = await render(<FriendRemindersRow friendId={1} friendName="Asha" netBalance={-50} />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(small.getByText('Friendly reminders')).toBeTruthy());
    expect(owing.queryByText(/Reminders about|Friendly reminders/)).toBeNull();
    expect(owingLittle.queryByText(/Reminders about|Friendly reminders/)).toBeNull();
  });

  it("names who is reminded from the server, and doesn't promise one for a Friend's EMI balance", async () => {
    // On Finnri but with no row for the user: the user is nudged instead.
    global.fetch = jest.fn(() =>
      jsonResponse({ auto_remind: true, on_finnri: true, reminds_friend: false, remind_amount: 850, reminders_to_me: true })
    ) as unknown as typeof fetch;
    const nudged = await render(<FriendRemindersRow friendId={3} friendName="Priya" netBalance={850} />);
    await waitFor(() =>
      expect(
        nudged.getByText('Finnri reminds you to send one after 7, 14 and 28 days. Only while ₹100 or more is open.')
      ).toBeTruthy()
    );

    // ₹5,000 open, all of it a Friend's EMI the EMI already reminds about.
    global.fetch = jest.fn(() =>
      jsonResponse({ auto_remind: true, on_finnri: true, reminds_friend: true, remind_amount: 0, reminders_to_me: true })
    ) as unknown as typeof fetch;
    const emi = await render(<FriendRemindersRow friendId={3} friendName="Priya" netBalance={5000} />);
    await waitFor(() => expect(emi.getByText(/monthly reminders of their own/)).toBeTruthy());
    expect(emi.queryByText(/Only while ₹100 or more is open/)).toBeNull();
  });

  it('puts the switch back and says so when the change fails', async () => {
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => jsonResponse({ auto_remind: true, on_finnri: false }))
      .mockImplementationOnce(() => jsonResponse({ error: 'x' }, false)) as unknown as typeof fetch;
    const screen = await render(<FriendRemindersRow friendId={2} friendName="Asha" netBalance={500} />);
    await waitFor(() => expect(screen.getByText('Friendly reminders')).toBeTruthy());
    expect(screen.getByText('Finnri reminds you to send one after 7, 14 and 28 days. Only while ₹100 or more is open.')).toBeTruthy();
    await fireEvent(screen.getByLabelText('Friendly reminders'), 'valueChange', false);
    expect(screen.getByLabelText('Friendly reminders').props.value).toBe(true);
    expect(mockAlert).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' }));
  });
});

describe('the nudge and Remind', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useAuthStore.setState({
      token: 't',
      user: { uuid: 'u', is_guest: false, username: 'N', upi_id: 'n@okhdfc' },
    } as never);
  });

  it("names the server's amount, falling back to the balance", async () => {
    global.fetch = jest.fn(() => jsonResponse({ auto_remind: true, on_finnri: false, remind_amount: 400 })) as unknown as typeof fetch;
    expect(await remindAmountForNudge('t', 5, 5400)).toBe(400);
    global.fetch = jest.fn(() => jsonResponse({ auto_remind: true, on_finnri: false })) as unknown as typeof fetch;
    expect(await remindAmountForNudge('t', 5, 5400)).toBe(5400);
    global.fetch = jest.fn(() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    expect(await remindAmountForNudge('t', 5, 5400)).toBe(5400);
    expect(await remindAmountForNudge(null, 5, 5400)).toBe(5400);
  });

  it('counts a Remind only once the share sheet says it was shared', async () => {
    const fetchMock = jest.fn((_url: string, _init?: RequestInit) =>
      jsonResponse({ token: 'tok', expires_at: '2027-01-08T00:00:00Z' })
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const reminded = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/v1/split/friends/7/reminded'));
    const share = jest.spyOn(Share, 'share');
    try {
      const { result } = await renderHook(() => useRemindFriend());
      share.mockResolvedValueOnce({ action: 'dismissedAction' } as never);
      await act(() => result.current({ id: 7, name: 'Rahul' }, 850));
      expect(reminded()).toHaveLength(0);

      share.mockResolvedValueOnce({ action: 'sharedAction' } as never);
      await act(() => result.current({ id: 7, name: 'Rahul' }, 850));
      expect(reminded()).toHaveLength(1);
      expect(reminded()[0][1]).toEqual(expect.objectContaining({ method: 'POST' }));
    } finally {
      share.mockRestore();
    }
  });
});

describe('reminder copy', () => {
  it('never says owe or overdue', () => {
    for (const line of [
      friendRemindersLine('owed', 'Priya', true),
      friendRemindersLine('owed', 'Priya', false),
      friendRemindersLine('owing', 'Priya', true),
      friendRemindersLine('owed', 'Priya', true, { balance: 5000, remindAmount: 0 }),
    ]) {
      expect(line).not.toMatch(/\bowe|overdue/i);
    }
  });
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { FriendRemindersRow } from '@/components/split/FriendRemindersRow';
import { useAuthStore } from '@/hooks/use-auth-store';
import { needsYou } from '@/lib/notification-jobs';
import { notificationDestination, notificationKind, splitFriendLink } from '@/lib/notification-kinds';
import type { AppNotification } from '@/lib/notifications';
import { friendRemindersLine } from '@/lib/split-share';

/** SPL-AUTOREMIND: ../docs/split-autoremind/PLAN_2026-12-19.md. */

const mockAlert = jest.fn();
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: jest.fn(), alert: mockAlert }),
}));
jest.mock('@/lib/haptics', () => ({ haptics: { toggle: jest.fn(), select: jest.fn() } }));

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

  it('shows nothing under ₹100, or when the user owes someone not on Finnri', async () => {
    global.fetch = jest.fn(() => jsonResponse({ auto_remind: true, on_finnri: false })) as unknown as typeof fetch;
    const small = await render(<FriendRemindersRow friendId={1} friendName="Asha" netBalance={80} />);
    const owing = await render(<FriendRemindersRow friendId={1} friendName="Asha" netBalance={-500} />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    expect(small.queryByText('Friendly reminders')).toBeNull();
    expect(owing.queryByText(/Reminders about/)).toBeNull();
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

describe('reminder copy', () => {
  it('never says owe or overdue', () => {
    for (const line of [
      friendRemindersLine('owed', 'Priya', true),
      friendRemindersLine('owed', 'Priya', false),
      friendRemindersLine('owing', 'Priya', true),
    ]) {
      expect(line).not.toMatch(/\bowe|overdue/i);
    }
  });
});

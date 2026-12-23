import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { SplitInvitePrompt } from '@/components/split/SplitInvitePrompt';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { resetSessionPopups } from '@/lib/session-popups';
import { deferredSplitInvites, resetDeferredSplitInvites } from '@/lib/split-invite-deferrals';
import { useAuthStore } from '@/hooks/use-auth-store';
import { acceptSplitGroupInvite, fetchPendingSplitGroupInvites } from '@/lib/splits';

jest.mock('@/lib/splits', () => ({
  fetchPendingSplitGroupInvites: jest.fn(),
  acceptSplitGroupInvite: jest.fn(),
}));

// The prompt reports a failed join through the app's themed dialog host, so it
// has to be mounted inside one — the same as anywhere it renders for real.
const renderPrompt = () =>
  render(
    <AppDialogProvider>
      <SplitInvitePrompt />
    </AppDialogProvider>
  );

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const fetchPending = fetchPendingSplitGroupInvites as jest.MockedFunction<
  typeof fetchPendingSplitGroupInvites
>;
const accept = acceptSplitGroupInvite as jest.MockedFunction<typeof acceptSplitGroupInvite>;

const invite = (id: number, groupName: string) => ({
  id,
  token: `token-${id}`,
  group_id: id,
  group_name: groupName,
  owner_name: 'Nishant',
  created_at: '2026-08-18T00:00:00Z',
});

describe('split invite prompt', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetDeferredSplitInvites();
    resetSessionPopups();
    useAuthStore.setState({ token: 'auth-token', user: null });
  });

  it('brings the invite to the user with both answers', async () => {
    fetchPending.mockResolvedValue([invite(1, 'Couple')]);

    const screen = await renderPrompt();

    expect(await screen.findByText('Join Couple?')).toBeTruthy();
    expect(screen.getByText(/Nishant added you to Couple/)).toBeTruthy();
    expect(screen.getByText('Accept')).toBeTruthy();
    expect(screen.getByText('Check later')).toBeTruthy();
  });

  it('accepting joins the group and lands the user on it', async () => {
    fetchPending.mockResolvedValue([invite(2, 'Goa')]);
    accept.mockResolvedValue({} as never);

    const screen = await renderPrompt();
    const acceptButton = await screen.findByText('Accept');
    await fireEvent.press(acceptButton);

    expect(accept).toHaveBeenCalledWith('auth-token', 'token-2');
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/split', params: { groupId: '2' } })
    );
    expect(screen.queryByText('Join Goa?')).toBeNull();
  });

  it('checking later closes it without accepting anything', async () => {
    fetchPending.mockResolvedValue([invite(3, 'Flat')]);

    const screen = await renderPrompt();
    const laterButton = await screen.findByText('Check later');
    await fireEvent.press(laterButton);

    expect(accept).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Join Flat?')).toBeNull());
  });

  it('asks about an invite once: "check later" holds on the next launch too', async () => {
    fetchPending.mockResolvedValue([invite(4, 'Trip')]);

    const first = await renderPrompt();
    await fireEvent.press(await first.findByText('Check later'));
    await first.unmount();
    // Kept on the phone, not only for this launch.
    await waitFor(async () => expect([...(await deferredSplitInvites())]).toEqual([4]));

    resetSessionPopups();
    const second = await renderPrompt();
    await waitFor(() => expect(fetchPending).toHaveBeenCalledTimes(2));
    expect(second.queryByText('Join Trip?')).toBeNull();
    await second.unmount();
  });

  it('asks about one group a session, and the next one after that', async () => {
    fetchPending.mockResolvedValue([invite(5, 'Couple'), invite(6, 'Office')]);

    const screen = await renderPrompt();
    await fireEvent.press(await screen.findByText('Check later'));
    await waitFor(() => expect(screen.queryByText('Join Couple?')).toBeNull());
    expect(screen.queryByText('Join Office?')).toBeNull();
    await screen.unmount();

    resetSessionPopups();
    const next = await renderPrompt();
    expect(await next.findByText('Join Office?')).toBeTruthy();
  });

  it('stays out of the way when nobody is signed in', async () => {
    useAuthStore.setState({ token: null, user: null });

    const screen = await renderPrompt();

    expect(fetchPending).not.toHaveBeenCalled();
    expect(screen.toJSON()).toBeNull();
  });
});

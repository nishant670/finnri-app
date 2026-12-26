import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import SplitInviteScreen from '@/app/invite/split/[token]';
import { useAuthStore } from '@/hooks/use-auth-store';
import { ApiError } from '@/lib/api-error';
import {
  acceptSplitGroupInvite,
  fetchSplitGroupInvite,
  fetchSplitGroups,
  type SplitGroup,
} from '@/lib/splits';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ token: 'invite-token' }),
}));

jest.mock('@/lib/splits', () => ({
  acceptSplitGroupInvite: jest.fn(),
  fetchSplitGroupInvite: jest.fn(),
  fetchSplitGroups: jest.fn(),
}));

const accept = jest.mocked(acceptSplitGroupInvite);
const fetchInvite = jest.mocked(fetchSplitGroupInvite);
const fetchGroups = jest.mocked(fetchSplitGroups);

const GROUP_ROUTE = { pathname: '/(tabs)/split', params: { groupId: '7' } };

const group = (id: number, extra: Partial<SplitGroup> = {}) =>
  ({ id, user_id: 1, name: 'Goa', ...extra }) as SplitGroup;

const me = { slot: '4', friend_id: 0, name: '', is_viewer: true };
const owner = { slot: 'owner', friend_id: 9, name: 'Nishant', is_viewer: false };

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('split invite screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ token: 'auth-token', user: { uuid: 'u' } as never });
    fetchInvite.mockResolvedValue({
      token: 'invite-token',
      group: group(7),
      owner_name: 'Nishant',
      member_count: 2,
    } as never);
  });

  it('takes a member straight to the group, with nothing accepted and no Join card', async () => {
    const groups = deferred<SplitGroup[]>();
    fetchGroups.mockReturnValue(groups.promise);

    const screen = await render(<SplitInviteScreen />);
    await waitFor(() => expect(fetchInvite).toHaveBeenCalledWith('auth-token', 'invite-token'));
    // The invite has answered and the check has not: still the skeleton.
    expect(screen.getByTestId('split-invite-skeleton')).toBeTruthy();
    expect(screen.queryByText('Join Goa')).toBeNull();

    groups.resolve([group(3), group(7, { viewer_role: 'member', viewer_members: [owner, me] })]);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(GROUP_ROUTE));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(accept).not.toHaveBeenCalled();
    expect(screen.queryByText('Join Goa')).toBeNull();
    expect(screen.getByTestId('split-invite-skeleton')).toBeTruthy();
  });

  it('takes the owner straight to the group', async () => {
    fetchGroups.mockResolvedValue([group(7, { viewer_role: 'owner' })]);

    const screen = await render(<SplitInviteScreen />);

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(GROUP_ROUTE));
    expect(accept).not.toHaveBeenCalled();
    expect(screen.queryByText('Join Goa')).toBeNull();
  });

  it('asks somebody who is not in the group, and joins when they say so', async () => {
    fetchGroups.mockResolvedValue([group(3, { viewer_role: 'owner' })]);
    accept.mockResolvedValue({ group: group(7) } as never);

    const screen = await render(<SplitInviteScreen />);

    expect(await screen.findByText('Join Goa')).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Join group'));
    expect(accept).toHaveBeenCalledWith('auth-token', 'invite-token');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(GROUP_ROUTE));
  });

  it('asks somebody the owner took off the roster, though the group is still in their list', async () => {
    fetchGroups.mockResolvedValue([group(7, { viewer_role: 'member' })]);

    const screen = await render(<SplitInviteScreen />);

    expect(await screen.findByText('Join Goa')).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('shows the invite when the check fails', async () => {
    fetchGroups.mockRejectedValue(new Error('offline'));

    const screen = await render(<SplitInviteScreen />);

    expect(await screen.findByText('Join Goa')).toBeTruthy();
    expect(screen.queryByText('offline')).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  describe('when the link has run out', () => {
    const gone = () =>
      new ApiError(
        'This invite link has expired. Ask your friend for a new one.',
        410,
        'split_group_invite_expired',
      );

    it('says so and offers no Join button', async () => {
      fetchInvite.mockRejectedValue(gone());
      fetchGroups.mockResolvedValue([]);

      const screen = await render(<SplitInviteScreen />);

      expect(await screen.findByText('This invite link has expired')).toBeTruthy();
      expect(screen.getByText(/works for 3 days\. Ask your friend to share a new one/)).toBeTruthy();
      expect(screen.queryByText('Join group')).toBeNull();

      await fireEvent.press(screen.getByText('Go to Splits'));
      expect(accept).not.toHaveBeenCalled();
      expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/split');
    });

    it('says so when it runs out on the open Join card', async () => {
      fetchGroups.mockResolvedValue([]);
      accept.mockRejectedValue(gone());

      const screen = await render(<SplitInviteScreen />);
      await fireEvent.press(await screen.findByText('Join group'));

      expect(await screen.findByText('This invite link has expired')).toBeTruthy();
      expect(screen.queryByText('Join group')).toBeNull();
    });

    it('keeps the ordinary error for an invite that is simply wrong', async () => {
      fetchInvite.mockRejectedValue(new ApiError('Not found.', 404, 'split_group_invite_not_found'));
      fetchGroups.mockResolvedValue([]);

      const screen = await render(<SplitInviteScreen />);

      expect(await screen.findByText('Not found.')).toBeTruthy();
      expect(screen.queryByText('This invite link has expired')).toBeNull();
    });
  });

  it('does not jump into the group after the screen has been left', async () => {
    const groups = deferred<SplitGroup[]>();
    fetchGroups.mockReturnValue(groups.promise);

    const screen = await render(<SplitInviteScreen />);
    await screen.unmount();
    groups.resolve([group(7, { viewer_role: 'owner' })]);
    await groups.promise;
    await new Promise((done) => setTimeout(done, 0));

    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('sends somebody signed out to sign in with the invite, without checking groups', async () => {
    useAuthStore.setState({ token: null, user: null });

    const screen = await render(<SplitInviteScreen />);
    await fireEvent.press(await screen.findByText('Sign in to join'));

    expect(fetchGroups).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/auth',
      params: { inviteToken: 'invite-token' },
    });
  });
});

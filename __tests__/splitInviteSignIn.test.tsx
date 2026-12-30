/**
 * Signing in from a group invite, through the real sign-in and invite screens
 * and the real router: the invite has to survive the trip to `/auth` and back.
 */
import { Stack, Tabs, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Text } from 'react-native';

import AuthFlow from '@/app/auth';
import SplitInviteScreen from '@/app/invite/split/[token]';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { guestCheckin } from '@/lib/auth';
import { acceptSplitGroupInvite, fetchSplitGroupInvite, fetchSplitGroups } from '@/lib/splits';
// Last: it swaps in its own reanimated mock, which lacks what the screens use.
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

jest.mock('@/lib/auth', () => ({ ...jest.requireActual('@/lib/auth'), guestCheckin: jest.fn() }));
jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'device'),
  getGuestSecret: jest.fn(async () => 'secret'),
}));
jest.mock('@/lib/splits', () => ({
  acceptSplitGroupInvite: jest.fn(),
  fetchSplitGroupInvite: jest.fn(),
  fetchSplitGroups: jest.fn(),
}));

function Splits() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <Text>{`splits group ${groupId}`}</Text>;
}

const routes = {
  _layout: () => (
    <AppDialogProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </AppDialogProvider>
  ),
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/index': () => <Text>home</Text>,
  '(tabs)/split': Splits,
  auth: AuthFlow,
  'invite/split/[token]': SplitInviteScreen,
};

const signInFromInvite = async () => {
  await renderRouter(routes, { initialUrl: '/invite/split/tok' });
  await fireEvent.press(await screen.findByText('Sign in to join'));
  await fireEvent.press(await screen.findByText('Start for free'));
};

describe('signing in from a group invite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ token: null, user: null });
    jest.mocked(guestCheckin).mockResolvedValue({ user: { uuid: 'u' }, token: 'auth-token' } as never);
    jest.mocked(fetchSplitGroupInvite).mockResolvedValue({
      token: 'tok',
      group: { id: 7, name: 'Goa' },
      owner_name: 'Nishant',
      member_count: 2,
    } as never);
  });

  it('ends in the group for somebody already in it', async () => {
    jest.mocked(fetchSplitGroups).mockResolvedValue([{ id: 7, viewer_role: 'owner' }] as never);

    await signInFromInvite();

    expect(await screen.findByText('splits group 7')).toBeTruthy();
    expect(acceptSplitGroupInvite).not.toHaveBeenCalled();
  });

  it('comes back to the invite for somebody new, and joining ends in the group', async () => {
    jest.mocked(fetchSplitGroups).mockResolvedValue([]);
    jest.mocked(acceptSplitGroupInvite).mockResolvedValue({ group: { id: 7 } } as never);

    await signInFromInvite();

    expect(await screen.findByText('Join Goa')).toBeTruthy();
    expect(acceptSplitGroupInvite).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Join group'));
    await waitFor(() => expect(acceptSplitGroupInvite).toHaveBeenCalledWith('auth-token', 'tok'));
    expect(await screen.findByText('splits group 7')).toBeTruthy();
  });
});

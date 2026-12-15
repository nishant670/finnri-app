import { fireEvent, render, waitFor, within } from '@testing-library/react-native';

import SplitScreen from '@/components/split/SplitScreen';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { groupRosterUpdate } from '@/lib/split-screen-helpers';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useScrollToTop: jest.fn(),
    useLocalSearchParams: () => ({}),
    router: { push: jest.fn(), back: jest.fn() },
  };
});

jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: Object.assign(
    () => ({ token: 'session', user: { id: 1, uuid: 'u', username: 'Me', is_guest: false } }),
    { getState: () => ({ token: 'session' }) }
  ),
}));

describe('groupRosterUpdate', () => {
  it('removes only members who were on screen and are unticked now', () => {
    expect(groupRosterUpdate([7, 8], [7])).toEqual({ friend_ids: [7], removed_friend_ids: [8] });
  });

  it('removes nobody when only adding', () => {
    expect(groupRosterUpdate([7, 8], [7, 8, 9])).toEqual({
      friend_ids: [7, 8, 9],
      removed_friend_ids: [],
    });
  });

  it('never names somebody who was not on screen when the editor opened', () => {
    // 9 joined by link after the editor opened: absent from both lists, so
    // the server keeps them.
    expect(groupRosterUpdate([7, 8], [7, 8]).removed_friend_ids).toEqual([]);
  });

  it('drops repeats', () => {
    expect(groupRosterUpdate([7, 7, 8], [7, 7])).toEqual({
      friend_ids: [7],
      removed_friend_ids: [8],
    });
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asha = { id: 7, name: 'Asha', created_at: '2026-07-01T00:00:00Z' };
const ravi = { id: 8, name: 'Ravi', created_at: '2026-07-01T00:00:00Z' };
const meera = { id: 11, name: 'Meera', created_at: '2026-07-02T00:00:00Z' };
const group = {
  id: 3,
  user_id: 1,
  name: 'Goa',
  kind: 'trip',
  archived: false,
  viewer_role: 'owner',
  viewer_can_manage: true,
  members: [
    { id: 30, user_id: 1, group_id: 3, friend_id: 7, friend: asha },
    { id: 31, user_id: 1, group_id: 3, friend_id: 8, friend: ravi },
  ],
};

const serve = () => {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/split/groups/3' && init?.method === 'PUT') return json(group);
    if (url.pathname === '/v1/split/friends' && init?.method === 'POST') return json(meera, 201);
    if (url.pathname === '/v1/split/friends') return json([asha, ravi]);
    if (url.pathname === '/v1/split/groups') return json([group]);
    if (url.pathname === '/v1/split/balances') return json([]);
    if (url.pathname === '/v1/split/activity') return json({ items: [], total: 0 });
    if (url.pathname === '/v1/split/settlements/pending') return json({ settlements: [] });
    if (url.pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
    return json([]);
  }) as unknown as typeof fetch;
};

const groupPuts = () =>
  (global.fetch as jest.Mock).mock.calls
    .filter(
      ([input, init]) =>
        new URL(String(input)).pathname === '/v1/split/groups/3' && init?.method === 'PUT'
    )
    .map(([, init]) => JSON.parse(String(init?.body)));

const renderSplits = () =>
  render(
    <AppDialogProvider>
      <SplitScreen />
    </AppDialogProvider>
  );

const openGroup = async (screen: Awaited<ReturnType<typeof renderSplits>>) => {
  await fireEvent.press(await screen.findByLabelText('Open Goa'));
};

describe('saving a group names who was removed', () => {
  beforeEach(serve);

  it('the group editor sends the unticked member as removed', async () => {
    const screen = await renderSplits();
    await openGroup(screen);
    await fireEvent.press(await screen.findByLabelText('Group settings'));
    await fireEvent.press(await screen.findByLabelText('Edit group'));
    await fireEvent.press(within(await screen.findByTestId('group-members')).getByText('Ravi'));
    await fireEvent.press(screen.getByText('Save changes'));

    await waitFor(() => expect(groupPuts()).toHaveLength(1));
    expect(groupPuts()[0]).toMatchObject({ friend_ids: [7], removed_friend_ids: [8] });
  });

  it('the member picker sends the unticked member as removed', async () => {
    const screen = await renderSplits();
    await openGroup(screen);
    await fireEvent.press(await screen.findByLabelText('Group settings'));
    await fireEvent.press(await screen.findByText('Add existing friend'));
    await fireEvent.press(await screen.findByLabelText('Remove Ravi'));
    await fireEvent.press(screen.getByLabelText('Save group members'));

    await waitFor(() => expect(groupPuts()).toHaveLength(1));
    expect(groupPuts()[0]).toMatchObject({ friend_ids: [7], removed_friend_ids: [8] });
  });

  it('adding a new friend to the group removes nobody', async () => {
    const screen = await renderSplits();
    await openGroup(screen);
    await fireEvent.press(await screen.findByLabelText('Group settings'));
    await fireEvent.press(await screen.findByText('Add existing friend'));
    await fireEvent.press(await screen.findByText('Add someone new'));
    await fireEvent.changeText(await screen.findByPlaceholderText('Their name'), 'Meera');
    await fireEvent.press(screen.getByText('Save friend'));

    await waitFor(() => expect(groupPuts()).toHaveLength(1));
    expect(groupPuts()[0]).toEqual({
      name: 'Goa',
      kind: 'trip',
      friend_ids: [7, 8, 11],
      removed_friend_ids: [],
    });
  });
});

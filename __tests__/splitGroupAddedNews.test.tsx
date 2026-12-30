/**
 * "Added to the group" is raised once that group's screen is up.
 *
 * On Android every Modal is a window of its own and the one opened last sits
 * on top. The pop-up used to be raised first and the group screen opened a
 * moment later, so the pop-up sat behind it and only showed after the person
 * had left the group (27 Dec 2026 walk). A render test can't see window order;
 * what it can pin is that the group screen is already there when the pop-up
 * is asked for.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import SplitScreen from '@/components/split/SplitScreen';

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

const mockAlert = jest.fn();
const mockDialog = { alert: mockAlert, confirm: jest.fn(), choose: jest.fn() };
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => mockDialog,
  useOptionalAppDialog: () => mockDialog,
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asha = { id: 7, name: 'Asha', created_at: '2026-07-01T00:00:00Z' };
const kiran = { id: 9, name: 'Kiran', created_at: '2026-07-03T00:00:00Z' };
const member = (id: number, friend: typeof asha) => ({ id, user_id: 1, group_id: 3, friend_id: friend.id, friend });
const goa = {
  id: 3,
  user_id: 1,
  name: 'Goa',
  kind: 'trip',
  archived: false,
  viewer_role: 'owner',
  viewer_can_manage: true,
  members: [member(30, asha)],
};
const office = { ...goa, id: 4, name: 'Office', members: [{ ...member(40, asha), group_id: 4 }] };
const noContact = [{ friend_id: 9, name: 'Kiran', status: 'no_contact' }];

const serve = (afterAdd: unknown = { ...goa, members: [member(30, asha), member(32, kiran)], member_invites: noContact }) => {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/split/groups/3' && init?.method === 'PUT') return json(afterAdd);
    if (url.pathname === '/v1/split/friends') return json([asha, kiran]);
    if (url.pathname === '/v1/split/groups') return json([goa, office]);
    if (url.pathname === '/v1/split/balances') return json([]);
    if (url.pathname === '/v1/split/activity') return json({ items: [], total: 0 });
    if (url.pathname === '/v1/split/settlements/pending') return json({ settlements: [] });
    if (url.pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
    return json([]);
  }) as unknown as typeof fetch;
};

const addKiranToGoa = async () => {
  await render(<SplitScreen />);
  await fireEvent.press(await screen.findByLabelText('Open Goa'));
  await fireEvent.press(await screen.findByLabelText('Group settings'));
  await fireEvent.press(await screen.findByText('Add existing friend'));
  await fireEvent.press(await screen.findByText('Kiran'));
  await fireEvent.press(screen.getByLabelText('Save group members'));
};

describe('"Added to the group" after adding someone from the people picker', () => {
  afterEach(() => {
    mockAlert.mockReset();
  });

  it('is asked for once the group screen is up, not before it opens', async () => {
    serve();
    let groupScreenUp: boolean | null = null;
    mockAlert.mockImplementation(async () => {
      // "Group settings" is the group screen's own header button.
      groupScreenUp = screen.queryByLabelText('Group settings') !== null;
    });
    await addKiranToGoa();

    await waitFor(() => expect(mockAlert).toHaveBeenCalledTimes(1));
    expect(groupScreenUp).toBe(true);
    expect(mockAlert.mock.calls[0][0]).toMatchObject({
      title: 'Added to the group',
      tone: 'success',
      message: expect.stringContaining('Kiran has no email or phone saved'),
    });
  });

  it('is shown once, however often the group is opened afterwards', async () => {
    serve();
    mockAlert.mockResolvedValue(undefined);
    await addKiranToGoa();
    await waitFor(() => expect(mockAlert).toHaveBeenCalledTimes(1));

    await fireEvent(await screen.findByLabelText('Group settings'), 'press');
    await waitFor(() => expect(screen.queryByText('Add existing friend')).not.toBeNull());
    expect(mockAlert).toHaveBeenCalledTimes(1);
  });

  it('says nothing when the server reports nobody new', async () => {
    serve({ ...goa, members: [member(30, asha), member(32, kiran)], member_invites: [] });
    await addKiranToGoa();
    await screen.findByLabelText('Group settings');
    expect(mockAlert).not.toHaveBeenCalled();
  });
});

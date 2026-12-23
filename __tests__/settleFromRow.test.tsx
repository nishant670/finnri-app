import { fireEvent, render, waitFor } from '@testing-library/react-native';

import SplitScreen from '@/components/split/SplitScreen';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { considerRatingPrompt } from '@/lib/rating-prompt';

jest.mock('@/lib/rating-prompt', () => ({ considerRatingPrompt: jest.fn(() => jest.fn()) }));

beforeEach(() => (considerRatingPrompt as jest.Mock).mockClear());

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

// Reads through the selector, as the store does: the friend's page asks for its token alone.
jest.mock('@/hooks/use-auth-store', () => {
  const state = { token: 'session', user: { uuid: 'u', username: 'Me', is_guest: false } };
  return {
    useAuthStore: Object.assign(
      (selector?: (current: typeof state) => unknown) => (selector ? selector(state) : state),
      { getState: () => state }
    ),
  };
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const biwi = { id: 7, name: 'Biwi', created_at: '2026-07-01T00:00:00Z' };

const serve = (net: number) => {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/split/friends') return json([biwi]);
    if (url.pathname === '/v1/split/balances') {
      return json([
        {
          friend: biwi,
          total_owed_by_friend: Math.max(net, 0),
          total_owed_to_friend: Math.max(-net, 0),
          net_balance: net,
        },
      ]);
    }
    if (url.pathname === '/v1/split/activity') return json({ items: [], total: 0 });
    if (url.pathname === '/v1/split/settlements/pending') return json({ settlements: [] });
    if (url.pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
    return json([]);
  }) as unknown as typeof fetch;
};

const settlementPosts = () =>
  (global.fetch as jest.Mock).mock.calls.filter(
    ([input, init]) => new URL(String(input)).pathname === '/v1/split/settlements' && init?.method === 'POST'
  );

const renderSplits = () =>
  render(
    <AppDialogProvider>
      <SplitScreen />
    </AppDialogProvider>
  );

/** They owe the user, so the row's one button is Remind and Settle up is on their page. */
const settleFromPage = async (screen: Awaited<ReturnType<typeof renderSplits>>) => {
  await fireEvent.press(await screen.findByLabelText(/^Open Biwi, owes you/));
  await fireEvent.press(await screen.findByText('Settle up'));
};

describe('Settle up from a person (P24)', () => {
  it('starts on what they owe you, as Friend paid', async () => {
    serve(600);
    const screen = await renderSplits();
    await settleFromPage(screen);

    expect(await screen.findByDisplayValue(/^600(\.00)?$/)).toBeTruthy();
    expect(screen.getByText('Friend paid')).toBeTruthy();
  });

  it('starts on what you owe them, as You paid', async () => {
    serve(-250);
    const screen = await renderSplits();
    await fireEvent.press(await screen.findByLabelText('Settle up with Biwi, you owe ₹250'));

    expect(await screen.findByDisplayValue(/^250(\.00)?$/)).toBeTruthy();
  });

  // Production, 11 Dec 2026: the receiver recorded "Biwi paid me", and Biwi was
  // asked "Did it reach you?" about money she had sent. Money received needs
  // nobody's OK, so the check moves to the receiver's own screen.
  it('asks the receiver to check before saving money they got, and saves nothing on Check again', async () => {
    serve(600);
    const screen = await renderSplits();
    await settleFromPage(screen);
    await screen.findByDisplayValue(/^600(\.00)?$/);
    await fireEvent.press(screen.getByText('UPI'));
    await fireEvent.press(screen.getByText('Save settlement'));

    expect(await screen.findByText('₹600 from Biwi?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Check again'));
    expect(settlementPosts()).toHaveLength(0);
  });

  it('saves on the second Save settlement, as Friend paid, without a waiting notice', async () => {
    serve(600);
    const base = global.fetch as jest.Mock;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(String(input)).pathname === '/v1/split/settlements' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ id: 1, friend_id: 7, amount: '600.00', direction: 'friend_paid_user', status: 'confirmed', date: '2026-12-11' }),
          { status: 201 }
        );
      }
      return base(input, init);
    }) as unknown as typeof fetch;
    const screen = await renderSplits();
    await settleFromPage(screen);
    await screen.findByDisplayValue(/^600(\.00)?$/);
    await fireEvent.press(screen.getByText('UPI'));
    await fireEvent.press(screen.getByText('Save settlement'));
    await screen.findByText('₹600 from Biwi?');
    const buttons = screen.getAllByText('Save settlement');
    await fireEvent.press(buttons[buttons.length - 1]);

    await waitFor(() => expect(settlementPosts()).toHaveLength(1));
    const posts = settlementPosts();
    expect(JSON.parse(String(posts[0][1]?.body)).direction).toBe('friend_paid_user');
    expect(screen.queryByText('Waiting on confirmation')).toBeNull();
    // Settled with nothing left to agree: a moment Play may ask about.
    await waitFor(() => expect(considerRatingPrompt).toHaveBeenCalledTimes(1));
  });

  it('asks nothing twice when Save settlement is tapped twice', async () => {
    serve(600);
    const screen = await renderSplits();
    await settleFromPage(screen);
    await screen.findByDisplayValue(/^600(\.00)?$/);
    await fireEvent.press(screen.getByText('UPI'));
    const save = screen.getByText('Save settlement');
    await fireEvent.press(save);
    await fireEvent.press(save);
    await screen.findByText('₹600 from Biwi?');
    await fireEvent.press(screen.getByText('Check again'));
    expect(screen.queryByText('₹600 from Biwi?')).toBeNull();
  });

  // The payer's own claim is the one that waits, so it saves without the
  // receiver's check and says who now has to agree.
  it('saves You paid straight away and says it is waiting on them', async () => {
    serve(-250);
    const base = global.fetch as jest.Mock;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(String(input)).pathname === '/v1/split/settlements' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ id: 2, friend_id: 7, amount: '250.00', direction: 'user_paid_friend', status: 'pending', date: '2026-12-11' }),
          { status: 201 }
        );
      }
      return base(input, init);
    }) as unknown as typeof fetch;
    const screen = await renderSplits();
    await fireEvent.press(await screen.findByLabelText('Settle up with Biwi, you owe ₹250'));
    await screen.findByDisplayValue(/^250(\.00)?$/);
    await fireEvent.press(screen.getByText('UPI'));
    await fireEvent.press(screen.getByText('Save settlement'));

    await waitFor(() => expect(settlementPosts()).toHaveLength(1));
    expect(JSON.parse(String(settlementPosts()[0][1]?.body)).direction).toBe('user_paid_friend');
    expect(screen.queryByText(/from Biwi\?$/)).toBeNull();
    expect(await screen.findByText('Waiting on confirmation')).toBeTruthy();
    expect(considerRatingPrompt).not.toHaveBeenCalled();
  });
});

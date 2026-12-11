import { fireEvent, render, waitFor } from '@testing-library/react-native';

import SplitScreen from '@/components/split/SplitScreen';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { duplicateSettlementQuestion } from '@/lib/splits';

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
    () => ({ token: 'session', user: { uuid: 'u', username: 'Me', is_guest: false } }),
    { getState: () => ({ token: 'session' }) }
  ),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const biwi = { id: 7, name: 'Biwi', linked_user_id: 44, created_at: '2026-07-01T00:00:00Z' };

const duplicate = {
  error: 'possible_duplicate_settlement',
  match: {
    id: 90,
    amount: 250,
    date: '2026-12-11',
    created_at: new Date().toISOString(),
    recorded_by_name: 'Biwi',
    direction: 'you_paid_them',
  },
};

const saved = (id: number) =>
  json(
    { id, friend_id: 7, amount: '250.00', direction: 'user_paid_friend', status: 'pending', date: '2026-12-11' },
    201
  );

type Answer = (body: Record<string, unknown>, attempt: number) => Response;

/**
 * Splits with Biwi, who is owed ₹250, and a settlements endpoint that answers
 * each POST through `answer`. `pending` is what /settlements/pending lists.
 */
const serve = (answer: Answer, pending: unknown[] = []) => {
  let attempts = 0;
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/split/settlements' && init?.method === 'POST') {
      attempts += 1;
      return answer(JSON.parse(String(init.body)), attempts);
    }
    if (/^\/v1\/split\/settlements\/\d+\/deny$/.test(url.pathname)) {
      return json({ id: 31, friend_id: 7, amount: '400.00', direction: 'user_paid_friend', status: 'denied', date: '2026-12-10' });
    }
    if (url.pathname === '/v1/split/friends') return json([biwi]);
    if (url.pathname === '/v1/split/balances') {
      return json([{ friend: biwi, total_owed_by_friend: 0, total_owed_to_friend: 250, net_balance: -250 }]);
    }
    if (url.pathname === '/v1/split/activity') return json({ items: [], total: 0 });
    if (url.pathname === '/v1/split/settlements/pending') return json({ settlements: pending });
    if (url.pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
    return json([]);
  }) as unknown as typeof fetch;
};

const settlementPosts = () =>
  (global.fetch as jest.Mock).mock.calls.filter(
    ([input, init]) => new URL(String(input)).pathname === '/v1/split/settlements' && init?.method === 'POST'
  );

const postBody = (index: number) => JSON.parse(String(settlementPosts()[index][1]?.body));
const postKey = (index: number) => new Headers(settlementPosts()[index][1]?.headers).get('Idempotency-Key');

const renderSplits = () =>
  render(
    <AppDialogProvider>
      <SplitScreen />
    </AppDialogProvider>
  );

/** Open Settle up with Biwi (You paid ₹250) and save it. */
const saveYouPaid = async (screen: Awaited<ReturnType<typeof renderSplits>>) => {
  await fireEvent.press(await screen.findByLabelText('Settle up with Biwi'));
  await screen.findByDisplayValue(/^250(\.00)?$/);
  await fireEvent.press(screen.getByText('UPI'));
  await fireEvent.press(screen.getByText('Save settlement'));
};

describe('the same payment recorded from both sides', () => {
  it('asks "Same payment?" on a 409 and, on Same payment, saves nothing more', async () => {
    serve(() => json(duplicate, 409));
    const screen = await renderSplits();
    await saveYouPaid(screen);

    expect(await screen.findByText('Same payment?')).toBeTruthy();
    expect(screen.getByText(/^Biwi already recorded getting ₹250 from you, today at .+\. Is this the same payment\?$/)).toBeTruthy();
    expect(postBody(0).duplicate_check).toBe(true);

    await fireEvent.press(screen.getByText('Same payment'));

    expect(await screen.findByText('Already counted')).toBeTruthy();
    expect(settlementPosts()).toHaveLength(1);
    expect(screen.queryByText('Waiting on confirmation')).toBeNull();
  });

  it('resends once without the check, on a fresh attempt key, for a different payment', async () => {
    serve((_body, attempt) => (attempt === 1 ? json(duplicate, 409) : saved(12)));
    const screen = await renderSplits();
    await saveYouPaid(screen);
    await screen.findByText('Same payment?');

    await fireEvent.press(screen.getByText('Different payment'));

    await waitFor(() => expect(settlementPosts()).toHaveLength(2));
    expect(postBody(1)).toMatchObject({ duplicate_check: false, amount: 250, direction: 'user_paid_friend' });
    expect(postKey(1)).toBeTruthy();
    expect(postKey(1)).not.toBe(postKey(0));
    expect(await screen.findByText('Waiting on confirmation')).toBeTruthy();
  });

  it('keeps the sheet open and saves nothing when the question is dismissed', async () => {
    serve(() => json(duplicate, 409));
    const screen = await renderSplits();
    await saveYouPaid(screen);
    await screen.findByText('Same payment?');

    await fireEvent.press(screen.getByLabelText('Not now'));

    await waitFor(() => expect(screen.queryByText('Same payment?')).toBeNull());
    expect(settlementPosts()).toHaveLength(1);
    expect(screen.getByText('Save settlement')).toBeTruthy();
    expect(screen.queryByText('Already counted')).toBeNull();
  });

  it('saves once, asking nothing, on a server that ignores the check', async () => {
    serve(() => saved(13));
    const screen = await renderSplits();
    await saveYouPaid(screen);

    expect(await screen.findByText('Waiting on confirmation')).toBeTruthy();
    expect(settlementPosts()).toHaveLength(1);
    expect(screen.queryByText('Same payment?')).toBeNull();
  });

  it('words the question for money they say they paid you', () => {
    const { message } = duplicateSettlementQuestion(
      { ...duplicate.match, amount: 1500, direction: 'they_paid_you', created_at: '' , date: '2026-01-02' },
      'Your friend'
    );
    expect(message).toMatch(/^Biwi already recorded paying you ₹1,500, .+\. Is this the same payment\?$/);
  });
});

describe('"Did it reach you?" — Already recorded', () => {
  it('denies with the already_recorded reason after asking', async () => {
    serve(() => saved(14), [
      {
        id: 31,
        user_id: 44,
        friend_id: 9,
        amount: '400.00',
        direction: 'user_paid_friend',
        status: 'pending',
        date: '2026-12-10',
        recorded_by_name: 'Biwi',
      },
    ]);
    const screen = await renderSplits();
    await fireEvent.press(await screen.findByLabelText('Already recorded this settlement'));
    expect(await screen.findByText('Already recorded?')).toBeTruthy();
    expect(screen.getByText(/this ₹400 payment yourself\. This copy comes off, so it isn't counted twice\./)).toBeTruthy();

    const buttons = screen.getAllByText('Already recorded');
    await fireEvent.press(buttons[buttons.length - 1]);

    await waitFor(() => {
      const deny = (global.fetch as jest.Mock).mock.calls.find(
        ([input]) => new URL(String(input)).pathname === '/v1/split/settlements/31/deny'
      );
      expect(deny).toBeTruthy();
      expect(JSON.parse(String(deny?.[1]?.body))).toEqual({ reason: 'already_recorded' });
    });
  });
});

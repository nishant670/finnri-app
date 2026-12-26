import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { ScrollView, View } from 'react-native';

import SplitScreen from '@/components/split/SplitScreen';
import { ToConfirmRequests } from '@/components/split/ToConfirmRequests';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import type { PaymentClaim } from '@/lib/split-share';
import type { SplitSettlement } from '@/lib/splits';

/** "To confirm · N" on Splits: payment claims and settlement requests in one card. */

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

const claim = (over: Partial<PaymentClaim> = {}): PaymentClaim => ({
  id: 4,
  friend_id: 1,
  friend: { id: 1, name: 'Rahul' } as PaymentClaim['friend'],
  amount: 1200,
  status: 'pending',
  created_at: '',
  ...over,
});

const settlement = (over: Partial<SplitSettlement> = {}): SplitSettlement => ({
  id: 41,
  user_id: 2,
  friend_id: 9,
  amount: 800,
  direction: 'user_paid_friend',
  date: '2026-12-20',
  notes: 'For the groceries',
  payment_mode: 'cash',
  status: 'pending',
  recorded_by_name: 'Meera',
  group_name: 'Flat 302',
  ...over,
});

const setup = async (props: Partial<Parameters<typeof ToConfirmRequests>[0]>) => {
  const onDecideClaim = jest.fn();
  const onDecideSettlement = jest.fn();
  const screen = await render(
    <ToConfirmRequests
      claims={[]}
      decidingClaimId={null}
      onDecideClaim={onDecideClaim}
      settlements={[]}
      decidingSettlementId={null}
      onDecideSettlement={onDecideSettlement}
      {...props}
    />
  );
  return { screen, onDecideClaim, onDecideSettlement };
};

describe('To confirm', () => {
  it('draws nothing when nothing is waiting', async () => {
    const { screen } = await setup({});
    expect(screen.queryByTestId('split-to-confirm')).toBeNull();
  });

  it('puts both kinds under one heading', async () => {
    const { screen } = await setup({ claims: [claim()], settlements: [settlement()] });
    expect(screen.getByText('To confirm · 2')).toBeTruthy();
    // Not counted yet, so it stays what the friend says.
    expect(screen.getByText('Rahul says they paid you ₹1,200')).toBeTruthy();
    expect(screen.getByText('By UPI link · not counted yet')).toBeTruthy();
    expect(screen.getByText('Meera paid you ₹800')).toBeTruthy();
    expect(screen.getByText('Cash · Flat 302')).toBeTruthy();
    expect(screen.getByText('“For the groceries”')).toBeTruthy();
    expect(screen.queryByText(/See all/)).toBeNull();
  });

  it('turns the direction around, and claims no more than was recorded', async () => {
    const { screen } = await setup({
      settlements: [
        settlement({ id: 1, direction: 'friend_paid_user' }),
        settlement({ id: 2, direction: 'other' as never, payment_mode: 'other', group_name: '' }),
        settlement({ id: 3, recorded_by_name: '', payment_mode: '' }),
      ],
    });
    expect(screen.getByText('Meera says you paid them ₹800')).toBeTruthy();
    expect(screen.getByText('Meera recorded a settlement of ₹800')).toBeTruthy();
    expect(screen.getByText('Someone paid you ₹800')).toBeTruthy();
    expect(screen.queryByText(/Other/)).toBeNull();
    await fireEvent.press(screen.getByLabelText('About this settlement: Meera says you paid them ₹800'));
    expect(screen.getByText('Meera says you paid them ₹800 in cash.')).toBeTruthy();
  });

  it('answers a claim with the same decisions', async () => {
    const row = claim();
    const { screen, onDecideClaim } = await setup({ claims: [row] });
    await fireEvent.press(screen.getByLabelText('Record ₹1,200 from Rahul'));
    expect(onDecideClaim).toHaveBeenLastCalledWith(row, 'record');
    await fireEvent.press(screen.getByLabelText('Not received: ₹1,200 from Rahul'));
    expect(onDecideClaim).toHaveBeenLastCalledWith(row, 'dismiss');
    expect(onDecideClaim).toHaveBeenCalledTimes(2);
  });

  it('answers a settlement with the same decisions, Already recorded one tap down', async () => {
    const row = settlement();
    const { screen, onDecideSettlement } = await setup({ settlements: [row] });
    await fireEvent.press(screen.getByText('Confirm'));
    expect(onDecideSettlement).toHaveBeenLastCalledWith(row, 'confirm');
    await fireEvent.press(screen.getByText('Deny'));
    expect(onDecideSettlement).toHaveBeenLastCalledWith(row, 'deny');

    expect(screen.queryByText('Already recorded')).toBeNull();
    await fireEvent.press(screen.getByLabelText('About this settlement: Meera paid you ₹800'));
    await fireEvent.press(screen.getByText('Already recorded'));
    expect(onDecideSettlement).toHaveBeenLastCalledWith(row, 'already_recorded');
  });

  it('keeps each explanation behind its "?", word for word', async () => {
    const { screen } = await setup({ claims: [claim()], settlements: [settlement()] });
    expect(screen.queryByText(/Record it once you see/)).toBeNull();
    expect(screen.queryByText(/already counted in your balance/)).toBeNull();

    const about = screen.getByLabelText('About the ₹1,200 payment from Rahul');
    await fireEvent.press(about);
    expect(screen.getByText('₹1,200 by UPI, from the link you sent.')).toBeTruthy();
    expect(
      screen.getByText('Not counted yet. Record it once you see the money in your UPI app or bank.')
    ).toBeTruthy();
    // Only its own row opens, and a second tap folds it.
    expect(screen.queryByText(/already counted in your balance/)).toBeNull();
    await fireEvent.press(about);
    expect(screen.queryByText(/Record it once you see/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('About this settlement: Meera paid you ₹800'));
    expect(screen.getByText('Meera says they paid you ₹800 in cash.')).toBeTruthy();
    expect(
      screen.getByText(
        'It is already counted in your balance. Deny it and the balance goes back. Already recorded only if you saved this same payment yourself, so it counts once.'
      )
    ).toBeTruthy();
  });

  it('shows a long note in full once the "?" is open', async () => {
    const notes = 'For the groceries on Sunday, the gas cylinder and half of the cab back from the station';
    const { screen } = await setup({ settlements: [settlement({ notes })] });
    expect(screen.getByText(`“${notes}”`).props.numberOfLines).toBe(1);
    await fireEvent.press(screen.getByLabelText(/^About this settlement/));
    expect(screen.getByText(`“${notes}”`).props.numberOfLines).toBeUndefined();
  });

  it('locks the row being answered, and only that row', async () => {
    // The same id on both sides: a claim's decision must not lock a settlement.
    const { screen, onDecideClaim, onDecideSettlement } = await setup({
      claims: [claim({ id: 41 })],
      settlements: [settlement({ id: 41 })],
      decidingSettlementId: 41,
    });
    await fireEvent.press(screen.getByLabelText(/^About this settlement/));
    for (const label of ['Confirm', 'Deny', 'Already recorded']) {
      await fireEvent.press(screen.getByLabelText(`${label}: Meera paid you ₹800`));
    }
    expect(onDecideSettlement).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Record it'));
    expect(onDecideClaim).toHaveBeenCalledTimes(1);
  });

  it('shows three, then all of them', async () => {
    const { screen } = await setup({
      claims: [claim({ id: 1 }), claim({ id: 2 })],
      settlements: [settlement({ id: 1 }), settlement({ id: 2 }), settlement({ id: 3 })],
    });
    expect(screen.getByText('To confirm · 5')).toBeTruthy();
    expect(screen.getAllByText('Record it')).toHaveLength(2);
    expect(screen.getAllByText('Confirm')).toHaveLength(1);
    await fireEvent.press(screen.getByText('See all 5'));
    expect(screen.getAllByText('Confirm')).toHaveLength(3);
    await fireEvent.press(screen.getByText('Show fewer'));
    expect(screen.getAllByText('Confirm')).toHaveLength(1);
  });
});

describe('To confirm on the Splits screen', () => {
  afterEach(() => jest.restoreAllMocks());

  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it('shows on Balances and Activity, and Confirm calls the same endpoint once', async () => {
    let answered = false;
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input));
      if (pathname === '/v1/split/settlements/pending') {
        return json({ settlements: answered ? [] : [settlement()] });
      }
      if (pathname === '/v1/split/activity') return json({ items: [], total: 0 });
      if (pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
      if (pathname.endsWith('/confirm')) {
        answered = true;
        return json({ ...settlement(), status: 'confirmed' });
      }
      return json([]);
    }) as unknown as typeof fetch;
    const screen = await render(
      <AppDialogProvider>
        <SplitScreen />
      </AppDialogProvider>
    );
    expect(await screen.findByText('To confirm · 1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-section-activity'));
    expect(screen.getByText('To confirm · 1')).toBeTruthy();

    const confirm = screen.getByText('Confirm');
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await waitFor(() => expect(screen.queryByText('To confirm · 1')).toBeNull());
    expect(
      (global.fetch as jest.Mock).mock.calls.filter(([input]) =>
        new URL(String(input)).pathname.endsWith('/v1/split/settlements/41/confirm')
      )
    ).toHaveLength(1);
  });

  it('scrolls an opened "?" into view', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input));
      if (pathname === '/v1/split/settlements/pending') return json({ settlements: [settlement()] });
      if (pathname === '/v1/split/activity') return json({ items: [], total: 0 });
      if (pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
      return json([]);
    }) as unknown as typeof fetch;
    type Measure = (x: number, y: number, w: number, h: number) => void;
    const screen = await render(
      <AppDialogProvider>
        <SplitScreen />
      </AppDialogProvider>
    );
    await screen.findByText('To confirm · 1');

    // The list is 400 tall from y=100, and the opened row ends 88 below it.
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    jest.spyOn(ScrollView.prototype, 'getNativeScrollRef').mockReturnValue({
      measureInWindow: (callback: Measure) => callback(0, 100, 360, 400),
    } as never);
    jest
      .spyOn(View.prototype, 'measureInWindow')
      .mockImplementation((callback: Measure) => callback(0, 388, 360, 200));

    await fireEvent.press(screen.getByLabelText(/^About this settlement/));
    await fireEvent(screen.getByTestId('settlement-request-41'), 'layout', { nativeEvent: {} });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 100, animated: true });
  });
});

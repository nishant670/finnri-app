import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook } from '@testing-library/react-native';
import { AppState, Linking, Share } from 'react-native';

import { OwedChip } from '@/components/home/MonthChips';
import { SplitSettlementModal } from '@/components/split/SplitSettlementModal';
import { useAuthStore } from '@/hooks/use-auth-store';
import { SHARE_LINK_DEADLINE_MS, useRemindFriend } from '@/hooks/use-remind-friend';
import { notificationDestination } from '@/lib/notification-kinds';
import {
  isValidUpiId,
  owedToYou,
  paymentClaimConflictMessage,
  remindMessageWithLink,
  settleUrl,
  upiPayUrl,
} from '@/lib/split-share';
import type { SplitBalance, SplitFriend } from '@/lib/splits';

/** B5, splits as "get your money back": ../docs/splits-money-back/PLAN_2026-12-09.md. */

const mockConfirm = jest.fn();
const mockChoose = jest.fn();
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: mockConfirm, choose: mockChoose, alert: jest.fn() }),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
}));
jest.mock('@/lib/haptics', () => ({ haptics: { select: jest.fn() } }));

describe('UPI helpers', () => {
  it('accepts name@bank and empty, refuses the rest', () => {
    expect(isValidUpiId('')).toBe(true);
    expect(isValidUpiId(' Rahul.S@OkHDFC ')).toBe(true);
    expect(isValidUpiId('rahul')).toBe(false);
    expect(isValidUpiId('rahul@')).toBe(false);
    expect(isValidUpiId('98765 43210@ybl')).toBe(false);
  });

  it('builds a pay link with payee, amount and note', () => {
    expect(upiPayUrl({ upiId: 'Rahul@YBL', payeeName: 'Rahul S', amount: 1500 })).toBe(
      'upi://pay?pa=rahul@ybl&pn=Rahul%20S&am=1500.00&cu=INR&tn=Finnri%3A%20shared%20expenses'
    );
  });

  it('links the reminder to finnri.app/settle', () => {
    expect(settleUrl('abc_123')).toBe('https://finnri.app/settle/abc_123');
    expect(remindMessageWithLink('Asha Rao', 500, 'https://finnri.app/settle/x')).toBe(
      "Hi Asha! A friendly reminder about our shared expenses: ₹500 is still open. No rush. Here's what it's for, and you can pay by UPI: https://finnri.app/settle/x"
    );
    expect(remindMessageWithLink('Asha', 500, null)).toMatch(/No rush, settle whenever it suits you\.$/);
    // Friendly and guilt-free for both people (SPL-AUTOREMIND, owner 19 Dec).
    for (const message of [remindMessageWithLink('Asha', 500, 'https://finnri.app/settle/x'), remindMessageWithLink('Asha', 500, null)]) {
      expect(message).not.toMatch(/\bowe|overdue|due\b/i);
    }
  });

  it('S4: counts only what friends owe you, never net', () => {
    const balances = [
      { net_balance: 1200 },
      { net_balance: -900 },
      { net_balance: '300.5' },
    ] as unknown as SplitBalance[];
    expect(owedToYou(balances)).toBe(1500.5);
  });
});

describe('OwedChip (S4; a chip on Home\u2019s month card since 17 Dec)', () => {
  it('shows from ₹100 and opens Splits', async () => {
    const onPress = jest.fn();
    const screen = await render(<OwedChip amount={3400} onPress={onPress} />);
    expect(screen.getByText('Friends owe ₹3,400')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-owed-chip'));
    expect(onPress).toHaveBeenCalled();
  });

  it('stays hidden under ₹100', async () => {
    const screen = await render(<OwedChip amount={99} onPress={jest.fn()} />);
    expect(screen.queryByTestId('home-owed-chip')).toBeNull();
    await screen.rerender(<OwedChip amount={100} onPress={jest.fn()} />);
    expect(screen.getByTestId('home-owed-chip')).toBeTruthy();
  });
});

describe('which site a pay link opens', () => {
  const profiles = (
    jest.requireActual('../eas.json') as {
      build: Record<string, { env: { EXPO_PUBLIC_API_URL: string } }>;
    }
  ).build;

  it('is staging for the Preview build and the live site for production', () => {
    expect(settleUrl('t', profiles.preview.env.EXPO_PUBLIC_API_URL)).toBe(
      'https://staging.finnri.app/settle/t'
    );
    expect(settleUrl('t', profiles.production.env.EXPO_PUBLIC_API_URL)).toBe(
      'https://finnri.app/settle/t'
    );
  });

  it('is the live site for any address it does not know', () => {
    for (const api of [
      'http://127.0.0.1:8080',
      '',
      'https://ez-money-be-staging.up.railway.app.example.com',
      'https://api.finnri.app/ez-money-be-staging.up.railway.app',
    ]) {
      expect(settleUrl('t', api)).toBe('https://finnri.app/settle/t');
    }
  });
});

describe('Remind with a link (S1, S2)', () => {
  const friend = { id: 7, name: 'Rahul Sharma' };
  let share: jest.SpyInstance;

  beforeEach(async () => {
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    mockConfirm.mockReset();
    mockChoose.mockReset();
    mockPush.mockReset();
    await AsyncStorage.clear();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ token: 'tok123', expires_at: '2027-01-08T00:00:00Z' }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => share.mockRestore());

  it('sends the private link when a UPI ID is saved', async () => {
    useAuthStore.setState({
      token: 't',
      user: { uuid: 'u', is_guest: true, username: 'N', upi_id: 'n@okhdfc' },
    });
    const { result } = await renderHook(() => useRemindFriend());
    await act(() => result.current(friend, 1500));
    expect(mockChoose).not.toHaveBeenCalled();
    expect(share).toHaveBeenCalledWith({
      message: expect.stringContaining('https://finnri.app/settle/tok123'),
    });
  });

  it('asks once for a UPI ID, and Add opens the profile instead of sending', async () => {
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: true, username: 'N' } });
    mockChoose.mockResolvedValue('primary');
    const { result } = await renderHook(() => useRemindFriend());
    await act(() => result.current(friend, 1500));
    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(mockChoose.mock.calls[0][0]).toMatchObject({
      title: 'Add your UPI ID?',
      primaryLabel: 'Add UPI ID',
      secondaryLabel: 'Send without it',
    });
    expect(mockPush).toHaveBeenCalledWith('/edit-profile');
    expect(share).not.toHaveBeenCalled();

    // Asked once: the next reminder just goes, with the link.
    await act(() => result.current(friend, 1500));
    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('"Send without it" sends the reminder', async () => {
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: true, username: 'N' } });
    mockChoose.mockResolvedValue('secondary');
    const { result } = await renderHook(() => useRemindFriend());
    await act(() => result.current(friend, 1500));
    expect(share).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('Back or a tap outside only closes the question: nothing is sent', async () => {
    // It was a yes/no question, so Android's Back counted as "Send without
    // it" and opened the share sheet (27 Dec 2026 walk).
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: true, username: 'N' } });
    mockChoose.mockResolvedValue(null);
    const { result } = await renderHook(() => useRemindFriend());
    await act(() => result.current(friend, 1500));
    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(share).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();

    // Still asked once per phone: the next Remind sends, without asking again.
    await act(() => result.current(friend, 1500));
    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('lets a sheet close itself before Add opens the profile', async () => {
    // FriendDetailModal is a modal: a screen pushed while it is up opens underneath.
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: true, username: 'N' } });
    mockChoose.mockResolvedValue('primary');
    const order: string[] = [];
    mockPush.mockImplementation(() => order.push('push'));
    const beforeNavigate = jest.fn(() => order.push('close'));
    const { result } = await renderHook(() => useRemindFriend({ beforeNavigate }));
    await act(() => result.current(friend, 1500));
    expect(order).toEqual(['close', 'push']);

    // Only for that one step: an ordinary reminder leaves the sheet alone.
    await act(() => result.current(friend, 1500));
    expect(beforeNavigate).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('ignores a second tap while the first reminder is still being made', async () => {
    useAuthStore.setState({
      token: 't',
      user: { uuid: 'u', is_guest: true, username: 'N', upi_id: 'n@okhdfc' },
    });
    let answer: (value: unknown) => void = () => {};
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    ) as unknown as typeof fetch;
    const { result } = await renderHook(() => useRemindFriend());
    // The hook keeps no state, so these calls need no act().
    const first = result.current(friend, 1500);
    await result.current(friend, 1500);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    answer({ ok: true, json: async () => ({ token: 'tok123', expires_at: '2027-01-08T00:00:00Z' }) });
    await first;
    expect(share).toHaveBeenCalledTimes(1);

    // And the next tap works again.
    const second = result.current(friend, 1500);
    answer({ ok: true, json: async () => ({ token: 'tok123', expires_at: '2027-01-08T00:00:00Z' }) });
    await second;
    expect(share).toHaveBeenCalledTimes(2);
  });

  it('sends without the link when the link never comes back', async () => {
    useAuthStore.setState({
      token: 't',
      user: { uuid: 'u', is_guest: true, username: 'N', upi_id: 'n@okhdfc' },
    });
    // A half-open connection: Android's fetch would wait for good.
    global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    const { result } = await renderHook(() => useRemindFriend());
    jest.useFakeTimers();
    try {
      const reminder = result.current(friend, 1500);
      await jest.advanceTimersByTimeAsync(SHARE_LINK_DEADLINE_MS - 1);
      expect(share).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await reminder;
      expect(share).toHaveBeenCalledWith({
        message: expect.stringMatching(/settle whenever it suits you\.$/),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('still reminds, without a link, when the link cannot be made', async () => {
    useAuthStore.setState({
      token: 't',
      user: { uuid: 'u', is_guest: true, username: 'N', upi_id: 'n@okhdfc' },
    });
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    const { result } = await renderHook(() => useRemindFriend());
    await act(() => result.current(friend, 1500));
    expect(share).toHaveBeenCalledWith({
      message: expect.stringMatching(/settle whenever it suits you\.$/),
    });
  });
});

describe('Settle up by UPI (S1)', () => {
  const friends = [
    { id: 1, name: 'Asha', upi_id: 'asha@ybl' },
    { id: 2, name: 'Ravi' },
  ] as SplitFriend[];

  const setup = async (over: Partial<React.ComponentProps<typeof SplitSettlementModal>> = {}) => {
    const h = {
      onChangeFriend: jest.fn(),
      onChangeDirection: jest.fn(),
      onChangePaymentMode: jest.fn(),
      onChangeAmount: jest.fn(),
      onChangeDate: jest.fn(),
      onChangeNotes: jest.fn(),
      onSave: jest.fn(),
      onClose: jest.fn(),
    };
    const screen = await render(
      <SplitSettlementModal
        visible
        saving={false}
        friends={friends}
        friendId={1}
        direction="user_paid_friend"
        amount="1,200"
        date="2026-12-09"
        notes=""
        paymentMode={null}
        errorMessage={null}
        {...h}
        {...over}
      />
    );
    return { screen, ...h };
  };

  it('offers Pay by UPI only when you pay a friend with a UPI ID', async () => {
    expect((await setup()).screen.getByText('Pay ₹1,200 by UPI')).toBeTruthy();
    expect((await setup({ friendId: 2 })).screen.queryByTestId('settle-pay-by-upi')).toBeNull();
    expect(
      (await setup({ direction: 'friend_paid_user' })).screen.queryByTestId('settle-pay-by-upi')
    ).toBeNull();
  });

  it('opens the UPI app, then asks before saving anything', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    let onChange: ((state: string) => void) | undefined;
    const listen = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, handler) => {
        onChange = handler as (state: string) => void;
        return { remove: jest.fn() } as never;
      });
    const { screen, onSave, onChangePaymentMode } = await setup();
    await act(async () => {
      fireEvent.press(screen.getByTestId('settle-pay-by-upi'));
    });
    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/^upi:\/\/pay\?pa=asha@ybl&pn=Asha&am=1200\.00/)
    );
    expect(onChangePaymentMode).toHaveBeenCalledWith('upi');
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => onChange?.('active'));
    expect(screen.getByTestId('settle-upi-question')).toBeTruthy();
    fireEvent.press(screen.getByText('Yes, save it'));
    expect(onSave).toHaveBeenCalledTimes(1);
    open.mockRestore();
    listen.mockRestore();
  });
});

describe('Payment claims (S2)', () => {
  it('a claim notification opens Splits', () => {
    expect(
      notificationDestination({ type: 'split.payment_claim', action_url: '/split/payment-claims' })
    ).toBe('/(tabs)/split');
  });
});

describe('Record refused (409)', () => {
  it('explains a Record that recorded nothing, and stays quiet for one already answered', () => {
    expect(paymentClaimConflictMessage('payment_claim_nothing_owed')?.title).toBe(
      'Nothing left to record'
    );
    expect(paymentClaimConflictMessage('payment_claim_friend_gone')?.title).toBe('Friend removed');
    expect(paymentClaimConflictMessage('payment_claim_already_decided')).toBeNull();
  });
});

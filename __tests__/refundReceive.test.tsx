import { fireEvent, render } from '@testing-library/react-native';

import { RefundReceiveSheet } from '@/components/transactions/RefundReceiveSheet';
import type { Account } from '@/lib/accounts';
import { ApiError } from '@/lib/api-error';
import { isRefundAlreadyRecorded, planRefundShare, refundShareCuts } from '@/lib/refundables';
import type { SplitBill } from '@/lib/splits';

/**
 * Device feedback, 9 Dec: ₹10,000 AC on rent paid in cash, ₹5,000 of it
 * refundable, split with Biwi owing ₹4,000 (40%). "Mark received" only flipped
 * a flag — no record of the money, no date, and Biwi still owed the full share.
 */
const bill = (overrides: Partial<SplitBill> = {}): SplitBill =>
  ({
    id: 3,
    user_id: 1,
    entry_id: 11,
    group_id: 4,
    group: { id: 4, name: 'Noida Home Greh Parvesh' },
    title: 'AC on rent',
    total_amount: 10000,
    currency: 'INR',
    date: '2026-08-19',
    participants: [
      { friend_id: 21, friend: { id: 21, name: 'Biwi' }, share_amount: 4000, direction: 'friend_owes_user' },
    ],
    ...overrides,
  }) as SplitBill;

const expense = {
  title: 'AC on rent',
  amount: 10000,
  refundable_amount: 5000,
  mode: 'Cash',
  account_id: 1,
};

const accounts: Account[] = [
  { id: 1, type: 'cash', name: 'Cash', color: '#000', is_default: true },
  { id: 7, type: 'bank', name: 'HDFC Savings', color: '#000', is_default: true },
];

describe('refundShareCuts', () => {
  it('gives each friend their part of the refund in the split ratio', () => {
    expect(refundShareCuts(bill(), 5000)).toEqual([
      { friendId: 21, name: 'Biwi', before: 4000, after: 2000 },
    ]);
  });

  // The server's maths (api#142), in paise: floor each cut, then hand the
  // paise left over to the largest remainders, earlier friend first on a tie.
  const cutsInPaise = (shares: number[], total: number, refund: number) =>
    refundShareCuts(
      bill({
        total_amount: total / 100,
        participants: shares.map((share, index) => ({
          friend_id: index + 1,
          share_amount: share / 100,
          direction: 'friend_owes_user' as const,
        })),
      }),
      refund / 100
    )?.map((cut) => Math.round((cut.before - cut.after) * 100));

  it('cuts shares the way the server does, to the paisa', () => {
    expect(cutsInPaise([3333, 3333, 3334], 10000, 1000)).toEqual([333, 333, 334]);
    expect(cutsInPaise([400000], 1000000, 500000)).toEqual([200000]);
    // 2 × 333.33…: the one paisa left over goes to the first friend.
    expect(cutsInPaise([100000, 100000], 300000, 100000)).toEqual([33334, 33333]);
  });

  it('stays exact on a bill of crores', () => {
    // share × refund passes 2^53 here: 2,000,000,000.4 paise, rounded up to
    // the friends' ceil.
    expect(cutsInPaise([4_000_000_000], 10_000_000_000, 5_000_000_001)).toEqual([2_000_000_001]);
  });

  it('cannot share a refund that takes a share to nothing', () => {
    expect(cutsInPaise([1000], 100000, 99960)).toBeUndefined();
    expect(
      planRefundShare(
        bill({
          total_amount: 1000,
          participants: [{ friend_id: 1, share_amount: 10, direction: 'friend_owes_user' }],
        }),
        999.6
      )
    ).toEqual({ shareable: false, reason: 'share-gone' });
  });

  it('cannot share a bill a friend paid, or a refund of the whole bill', () => {
    expect(
      refundShareCuts(
        bill({ participants: [{ friend_id: 21, share_amount: 4000, direction: 'user_owes_friend' }] }),
        5000
      )
    ).toBeNull();
    expect(refundShareCuts(bill(), 10000)).toBeNull();
    expect(refundShareCuts(null, 5000)).toBeNull();
  });
});

describe('isRefundAlreadyRecorded', () => {
  it('reads a 409 for a recorded refund as recorded, and nothing else', () => {
    expect(isRefundAlreadyRecorded(new ApiError('x', 409, 'refund_already_recorded'))).toBe(true);
    expect(isRefundAlreadyRecorded(new ApiError('x', 409, 'refund_written_off'))).toBe(false);
    expect(isRefundAlreadyRecorded(new Error('Network request failed'))).toBe(false);
  });
});

describe('RefundReceiveSheet', () => {
  const renderSheet = (
    splitBill: SplitBill | null = bill(),
    overrides: { expense?: typeof expense; accounts?: Account[] } = {}
  ) => {
    const onConfirm = jest.fn();
    const screen = render(
      <RefundReceiveSheet
        visible
        expense={overrides.expense ?? expense}
        splitBill={splitBill}
        accounts={overrides.accounts ?? accounts}
        submitting={false}
        error={null}
        onClose={jest.fn()}
        onConfirm={onConfirm}
        onAddAccount={jest.fn()}
      />
    );
    return { screen, onConfirm };
  };

  it('records the expected amount into the account it was paid from, shared with the split', async () => {
    const { screen, onConfirm } = renderSheet();
    const view = await screen;
    expect(view.getByText('Refund received')).toBeTruthy();
    expect(view.getByText("Biwi's share goes from ₹4,000 to ₹2,000")).toBeTruthy();

    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 5000, account_id: 1, mode: 'Cash', share_with_split: true })
    );
    expect(onConfirm.mock.calls[0][0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps it all when the refund was only yours', async () => {
    const { screen, onConfirm } = renderSheet();
    const view = await screen;
    await fireEvent.press(view.getByTestId('refund-receive-keep'));
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ share_with_split: false }));
  });

  it('records a part refund and previews its share', async () => {
    const { screen, onConfirm } = renderSheet();
    const view = await screen;
    await fireEvent.changeText(view.getByTestId('refund-receive-amount'), '2,500');
    expect(view.getByText("Biwi's share goes from ₹4,000 to ₹3,000")).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ amount: 2500 }));
  });

  it('refuses more than was paid', async () => {
    const { screen, onConfirm } = renderSheet(null);
    const view = await screen;
    await fireEvent.changeText(view.getByTestId('refund-receive-amount'), '12000');
    expect(view.getByText("It can't be more than the ₹10,000 you paid.")).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('asks nothing about a split the expense does not have', async () => {
    const { screen, onConfirm } = renderSheet(null);
    const view = await screen;
    expect(view.queryByText('Split it the same way')).toBeNull();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ share_with_split: false }));
  });

  it('offers only Keep it all when sharing would take a share to nothing', async () => {
    const { screen, onConfirm } = renderSheet(
      bill({ participants: [{ friend_id: 21, share_amount: 10, direction: 'friend_owes_user' }] }),
      { expense: { ...expense, refundable_amount: 9999.6 } }
    );
    const view = await screen;
    expect(view.queryByText('Split it the same way')).toBeNull();
    expect(view.getByText('Keep it all')).toBeTruthy();
    expect(view.getByText(/take someone's share to ₹0/)).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ share_with_split: false }));
  });

  it('puts a wallet refund back in the wallet', async () => {
    const wallet: Account = { id: 9, type: 'wallet', name: 'Amazon Pay', color: '#000', is_default: true };
    const { screen, onConfirm } = renderSheet(null, {
      expense: { ...expense, mode: 'Wallets', account_id: 9 },
      accounts: [...accounts, wallet],
    });
    const view = await screen;
    expect(view.getByText('Amazon Pay')).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ account_id: 9, mode: 'Wallets' }));
  });

  // A debit card is paid through Bank Account and is listed there since
  // linking (10 Dec), so its refund goes back to the card it was paid with.
  it('puts a debit card refund back on the debit card', async () => {
    const debit: Account = { id: 5, type: 'debit_card', name: 'HDFC Debit', color: '#000', is_default: false };
    const { screen, onConfirm } = renderSheet(null, {
      expense: { ...expense, mode: 'Bank Account', account_id: 5 },
      accounts: [...accounts, debit],
    });
    const view = await screen;
    expect(view.getByText('HDFC Debit')).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ account_id: 5, mode: 'Bank Account' }));
  });

  it("starts on the mode's default account when the expense's account is not offered", async () => {
    const other: Account = { id: 5, type: 'other', name: 'Misc', color: '#000', is_default: false };
    const { screen, onConfirm } = renderSheet(null, {
      expense: { ...expense, mode: 'Bank Account', account_id: 5 },
      accounts: [...accounts, other],
    });
    const view = await screen;
    expect(view.getByText('HDFC Savings')).toBeTruthy();
    await fireEvent.press(view.getByTestId('refund-receive-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ account_id: 7, mode: 'Bank Account' }));
  });
});

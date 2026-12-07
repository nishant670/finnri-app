import { fireEvent, render } from '@testing-library/react-native';

import { RefundReceiveSheet } from '@/components/transactions/RefundReceiveSheet';
import type { Account } from '@/lib/accounts';
import { refundShareCuts } from '@/lib/refundables';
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

  it('rounds to the paisa the way the server does', () => {
    const three = bill({
      total_amount: 3000,
      participants: [
        { friend_id: 1, share_amount: 1000, direction: 'friend_owes_user' },
        { friend_id: 2, share_amount: 1000, direction: 'friend_owes_user' },
      ],
    });
    expect(refundShareCuts(three, 1000)?.map((cut) => cut.after)).toEqual([666.67, 666.67]);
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

describe('RefundReceiveSheet', () => {
  const renderSheet = (splitBill: SplitBill | null = bill()) => {
    const onConfirm = jest.fn();
    const screen = render(
      <RefundReceiveSheet
        visible
        expense={expense}
        splitBill={splitBill}
        accounts={accounts}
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
});

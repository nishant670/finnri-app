import { fireEvent, render, waitFor } from '@testing-library/react-native';

import {
  TransactionFormModal,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import type { Account } from '@/lib/accounts';
import type { SplitFriend, SplitGroup } from '@/lib/splits';

const cashAccount: Account = {
  id: 1,
  type: 'cash',
  name: 'Cash',
  color: '#2ECC71',
  is_default: true,
};

const friends: SplitFriend[] = [
  { id: 11, name: 'Biwi' },
  { id: 12, name: 'Usha Rani' },
] as SplitFriend[];

const bubuDudu = {
  id: 5,
  name: 'Bubu Dudu',
  members: [
    { id: 1, friend_id: 11, friend: friends[0] },
    { id: 2, friend_id: 12, friend: friends[1] },
  ],
} as unknown as SplitGroup;

const splitForm = (overrides: Partial<EntryForm> = {}): Partial<EntryForm> => ({
  title: 'Dinner',
  amount: '',
  type: 'Expense',
  mode: 'Cash',
  category: 'Food & Drinks',
  date: '11 July 2026',
  time: '1:30 PM',
  notes: '',
  tag: 'General',
  currency: 'INR',
  accountId: 1,
  account: 'Cash',
  merchant: '',
  attachment: null,
  splitEnabled: true,
  splitGroupId: null,
  splitGroupName: '',
  splitParticipants: [
    { friendId: 11, friendName: '', shareAmount: '', direction: 'friend_owes_user' },
    { friendId: 12, friendName: '', shareAmount: '', direction: 'friend_owes_user' },
  ],
  ...overrides,
});

const renderSplitForm = async (overrides: Partial<EntryForm> = {}) => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const screen = await render(
    <TransactionFormModal
      visible
      isEdit
      initialData={splitForm(overrides)}
      onSave={onSave}
      onClose={jest.fn()}
      mode="manual"
      accounts={[cashAccount]}
      splitFriends={friends}
      splitGroups={[bubuDudu]}
    />
  );
  return { ...screen, onSave };
};

describe('entering split shares', () => {
  // The field used to round-trip every keystroke through the total: with no
  // amount yet, the percentage came back as 0 and the input emptied itself.
  it('keeps a percentage typed before the amount is known', async () => {
    const screen = await renderSplitForm();

    await fireEvent.press(screen.getByLabelText('Percentage'));
    const [firstShare] = screen.getAllByPlaceholderText('0%');
    await fireEvent.changeText(firstShare, '40');

    await waitFor(() => expect(screen.getAllByPlaceholderText('0%')[0].props.value).toBe('40'));
  });

  it('turns the percentage into money once the amount arrives', async () => {
    const screen = await renderSplitForm();

    await fireEvent.press(screen.getByLabelText('Percentage'));
    await fireEvent.changeText(screen.getAllByPlaceholderText('0%')[0], '40');
    await fireEvent.changeText(screen.getAllByPlaceholderText('0%')[1], '25');
    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '1000');
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(screen.onSave).toHaveBeenCalledTimes(1));
    expect(screen.onSave.mock.calls[0][0].splitParticipants).toEqual([
      expect.objectContaining({ friendId: 11, shareAmount: '400.00' }),
      expect.objectContaining({ friendId: 12, shareAmount: '250.00' }),
    ]);
  });

  // Two people plus the payer is three ways.
  it('splits equally before an amount exists, in percentages', async () => {
    const screen = await renderSplitForm();

    await fireEvent.press(screen.getByText('Equally'));

    await waitFor(() => expect(screen.getAllByText('33.33%')).toHaveLength(2));
  });

  it('splits equally in money when the amount is known, and shows your share (P7, P8)', async () => {
    const screen = await renderSplitForm({ amount: '900' });

    await fireEvent.press(screen.getByText('Equally'));

    await waitFor(() => expect(screen.getAllByText('₹300')).toHaveLength(3));
    expect(screen.getByText(/split 3 ways · nothing left to assign/)).toBeTruthy();
  });

  it('keeps an equal split even when the total changes', async () => {
    const screen = await renderSplitForm({ amount: '900' });

    await fireEvent.press(screen.getByText('Equally'));
    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '1200');

    await waitFor(() => expect(screen.getAllByText('₹400')).toHaveLength(3));
  });

  it('saves the share the equal split produced', async () => {
    const screen = await renderSplitForm({ amount: '900' });

    await fireEvent.press(screen.getByText('Equally'));
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(screen.onSave).toHaveBeenCalledTimes(1));
    expect(screen.onSave.mock.calls[0][0].splitParticipants).toEqual([
      expect.objectContaining({ friendId: 11, shareAmount: '300.00' }),
      expect.objectContaining({ friendId: 12, shareAmount: '300.00' }),
    ]);
  });

  it('says when the shares add up to more than the total', async () => {
    const screen = await renderSplitForm({ amount: '1000' });

    await fireEvent.changeText(screen.getAllByPlaceholderText('₹0')[0], '700');
    await fireEvent.changeText(screen.getAllByPlaceholderText('₹0')[1], '500');

    await waitFor(() => expect(screen.getByText(/more than the total/)).toBeTruthy());
    expect(screen.getByTestId('split-your-share').props.children).toBe('₹0');
  });

  it('splits a chosen group equally across its members', async () => {
    const screen = await renderSplitForm({ amount: '1200', splitParticipants: [] });

    await fireEvent.press(screen.getByText('Bubu Dudu'));
    await fireEvent.press(screen.getByText('Split equally'));

    await waitFor(() => {
      const shares = screen.getAllByPlaceholderText('₹0');
      expect(shares).toHaveLength(2);
      expect(shares[0].props.value).toBe('400.00');
      expect(shares[1].props.value).toBe('400.00');
    });
  });

  // An amount typed by hand is the whole instruction; a leftover percentage
  // would overwrite it the next time the total moved.
  it('lets an amount typed by hand survive a change to the total', async () => {
    const screen = await renderSplitForm({ amount: '1000' });

    await fireEvent.changeText(screen.getAllByPlaceholderText('₹0')[0], '250');
    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '2000');

    await waitFor(() =>
      expect(screen.getAllByPlaceholderText('₹0')[0].props.value).toBe('250')
    );
  });
});

describe('editing a saved split from its entry', () => {
  const saved = (shares: string[], amount: string) => ({
    amount,
    splitParticipants: shares.map((shareAmount, index) => ({
      friendId: index === 0 ? 11 : 12,
      friendName: '',
      shareAmount,
      direction: 'friend_owes_user' as const,
    })),
  });

  it('opens an equal split on Equally and divides a new total again', async () => {
    const screen = await renderSplitForm(saved(['100.00', '100.00'], '300'));

    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '450');
    await waitFor(() => expect(screen.getByTestId('split-your-share').props.children).toBe('₹150'));
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(screen.onSave).toHaveBeenCalledTimes(1));
    expect(screen.onSave.mock.calls[0][0].splitParticipants).toEqual([
      expect.objectContaining({ friendId: 11, shareAmount: '150.00' }),
      expect.objectContaining({ friendId: 12, shareAmount: '150.00' }),
    ]);
  });

  it('saves an untouched equal split with the shares it opened on', async () => {
    const screen = await renderSplitForm(saved(['33.34', '33.33'], '100'));

    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(screen.onSave).toHaveBeenCalledTimes(1));
    expect(screen.onSave.mock.calls[0][0].splitParticipants).toEqual([
      expect.objectContaining({ friendId: 11, shareAmount: '33.34' }),
      expect.objectContaining({ friendId: 12, shareAmount: '33.33' }),
    ]);
  });

  it('refuses a new total for exact amounts left as they were', async () => {
    const screen = await renderSplitForm(saved(['150.00', '50.00'], '300'));

    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '400');
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    expect(
      await screen.findByText(
        'Shares add up to ₹300 of ₹400. Change the shares, or choose Equally to divide the new total.'
      )
    ).toBeTruthy();
    expect(screen.onSave).not.toHaveBeenCalled();

    // Changing a share is the user's own say; what is left is theirs again.
    await fireEvent.changeText(screen.getAllByPlaceholderText('₹0')[0], '200');
    await fireEvent.press(screen.getByTestId('entry-save-button'));
    await waitFor(() => expect(screen.onSave).toHaveBeenCalledTimes(1));
  });
});

// BUG-4: a friend's EMI group takes no other bill; the add form used to offer
// it and the save came back as a bare 409.
describe('a friend EMI group in the split picker', () => {
  const emiGroup = {
    id: 9,
    name: 'Rahul EMI',
    holds_emi: true,
    members: [{ id: 3, friend_id: 11, friend: friends[0] }],
  } as unknown as SplitGroup;

  const renderWithGroups = async (overrides: Partial<EntryForm> = {}) =>
    render(
      <TransactionFormModal
        visible
        isEdit
        initialData={splitForm(overrides)}
        onSave={jest.fn().mockResolvedValue(undefined)}
        onClose={jest.fn()}
        mode="manual"
        accounts={[cashAccount]}
        splitFriends={friends}
        splitGroups={[bubuDudu, emiGroup]}
      />
    );

  it('is not offered', async () => {
    const screen = await renderWithGroups();
    expect(screen.getByText('Bubu Dudu')).toBeTruthy();
    expect(screen.queryByText('Rahul EMI')).toBeNull();
  });

  it('refuses to save into one, with the reason', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    const screen = await render(
      <TransactionFormModal
        visible
        isEdit
        initialData={splitForm({ amount: '900', splitGroupId: 9 })}
        onSave={onSave}
        onClose={jest.fn()}
        mode="manual"
        accounts={[cashAccount]}
        splitFriends={friends}
        splitGroups={[bubuDudu, emiGroup]}
      />
    );
    await fireEvent.press(screen.getByTestId('entry-save-button'));
    await waitFor(() =>
      expect(screen.getAllByText(/Rahul EMI is for one EMI and holds nothing else/).length).toBeGreaterThan(1)
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says why when one is already chosen', async () => {
    const screen = await renderWithGroups({ splitGroupId: 9 });
    expect(screen.getByText('Rahul EMI')).toBeTruthy();
    expect(screen.getByText(/Rahul EMI is for one EMI and holds nothing else/)).toBeTruthy();
    expect(screen.queryByText('Split equally')).toBeNull();
  });
});

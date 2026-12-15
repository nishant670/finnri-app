import { useState } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import {
  AddExpenseModal,
  SplitChoiceScreen,
  type ExpenseFlowScreen,
} from '@/components/split/expense/AddExpenseModal';
import type { EntryForm } from '@/components/transactions/TransactionFormModal';

const initialData: Partial<EntryForm> = {
  title: 'Dinner',
  amount: '1000',
  type: 'Expense',
  mode: 'UPI',
  category: 'Food & Drinks',
  date: '19 September 2026',
  time: '8:30 PM',
  merchant: 'Cafe',
  notes: 'Trip',
  tag: 'General',
  accountId: 2,
};
const accounts = [
  { id: 2, type: 'upi' as const, name: 'My bank', is_default: true, color: '#fff' },
];
function Composer({
  onSave,
  personalPayment = true,
  isEdit = true,
  draft = initialData,
  splitWithGroup = false,
}: {
  onSave: jest.Mock;
  personalPayment?: boolean;
  isEdit?: boolean;
  draft?: Partial<EntryForm>;
  splitWithGroup?: boolean;
}) {
  const [flowScreen, setFlowScreen] = useState<ExpenseFlowScreen>('expense');
  const [amount, setAmount] = useState('1000');
  return (
    <AddExpenseModal
      visible
      isEdit={isEdit}
      initialData={draft}
      accounts={accounts}
      amount={amount}
      onChangeAmount={setAmount}
      flowScreen={flowScreen}
      onChangeFlowScreen={setFlowScreen}
      personalPayment={personalPayment}
      splitWithGroup={splitWithGroup}
      payerLocked={false}
      groups={[]}
      selectedGroup={null}
      selectedGroupId={null}
      isGroupLocked={false}
      people={[
        { key: 'me', label: 'You', subtitle: '' },
        { key: '3', label: 'Riya', subtitle: '' },
      ]}
      selection={{
        selfKey: 'me',
        payerKey: personalPayment ? 'me' : '3',
        fullAmount: false,
        participantKeys: ['me', '3'],
        tab: 'equally',
        weights: {},
      }}
      onSelectGroup={jest.fn()}
      onSelectPayer={jest.fn()}
      onToggleParticipant={jest.fn()}
      onToggleAllParticipants={jest.fn()}
      onChangeAdjustSplitTab={jest.fn()}
      onChangeSplitWeight={jest.fn()}
      onApplySplit={() => setFlowScreen('expense')}
      onSave={onSave}
      onClose={jest.fn()}
    />
  );
}

it('infers new split expense categories from the collapsed title field', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(
    <Composer onSave={onSave} isEdit={false} draft={{ ...initialData, title: '', category: 'Misc' }} />
  );
  await fireEvent.changeText(await ui.findByTestId('entry-title-input'), 'Metro ride');
  expect(await ui.findByLabelText('Category Transport')).toBeTruthy();
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'Metro ride', category: 'Transport' }));
});

it('says a solo group\'s expense is split with everyone who joins, and saves it', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(<Composer onSave={onSave} isEdit={false} splitWithGroup />);
  expect(
    await ui.findByLabelText('Change split. Split equally with everyone who joins.')
  ).toBeTruthy();
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
});

it('offers Home payment/account and optional fields in Split and saves their edits', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(<Composer onSave={onSave} />);
  expect(ui.queryByText('Income')).toBeNull();
  expect(await ui.findByTestId('entry-account-picker')).toBeTruthy();
  await fireEvent.changeText(await ui.findByTestId('entry-title-input'), 'Birthday dinner');
  // The draft already has a merchant and a note, so More details is open on
  // them, with the tag and receipt beside them.
  await fireEvent.changeText(await ui.findByPlaceholderText('Shop or service'), 'Restaurant');
  await fireEvent.changeText(await ui.findByPlaceholderText('Add a note'), 'With friends');
  await fireEvent.press(await ui.findByTestId('entry-tag-picker'));
  await fireEvent.press(await ui.findByText('Lending'));
  expect(await ui.findByLabelText('Attach a receipt')).toBeTruthy();
  // A split composer owns its own allocation, so the sheet's split is not offered.
  expect(ui.queryByText('Split this expense')).toBeNull();
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toMatchObject({
    title: 'Birthday dinner',
    mode: 'UPI',
    accountId: 2,
    merchant: 'Restaurant',
    notes: 'With friends',
    tag: 'Lending',
  });
});

it('retains transaction edits while opening and returning from the allocation editor', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(<Composer onSave={onSave} />);
  await fireEvent.changeText(
    await ui.findByTestId('entry-title-input'),
    'Changed before allocation'
  );
  await fireEvent.press(await ui.findByLabelText(/Change split/));
  await fireEvent.press(await ui.findByText('More options'));
  await fireEvent.press(await ui.findByLabelText('Save'));
  expect((await ui.findByTestId('entry-title-input')).props.value).toBe(
    'Changed before allocation'
  );
});

it('keeps friend-paid expenses out of personal accounts and validates shared fields', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(<Composer onSave={onSave} personalPayment={false} />);
  expect(ui.queryByTestId('entry-account-picker')).toBeNull();
  // Their payment, so the row asks how they paid rather than offering the user's accounts.
  expect(await ui.findByLabelText('They paid UPI')).toBeTruthy();
  if (!ui.queryByTestId('entry-tag-picker')) {
    await fireEvent.press(await ui.findByTestId('entry-more-details'));
  }
  await fireEvent.press(await ui.findByTestId('entry-tag-picker'));
  expect(await ui.findByText('Refundable')).toBeTruthy();
  await fireEvent.press(await ui.findByText('Refundable'));
  expect(await ui.findByPlaceholderText('Shop or service')).toBeTruthy();
  await fireEvent.changeText(await ui.findByTestId('entry-amount-input'), '-1');
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  expect(onSave).not.toHaveBeenCalled();
  expect(await ui.findByText('Enter an amount above zero.')).toBeTruthy();
  await fireEvent.changeText(await ui.findByTestId('entry-amount-input'), '1000');
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toMatchObject({
    accountId: null,
    subscriptionEnabled: false,
    mode: 'UPI',
    tag: 'Refundable',
  });
});

it('changes payment mode through the shared picker instead of forcing Cash', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const ui = await render(<Composer onSave={onSave} />);
  await fireEvent.press(await ui.findByTestId('entry-account-picker'));
  await fireEvent.press(await ui.findByTestId('payment-mode-Bank Account'));
  await fireEvent.press(await ui.findByTestId('entry-save-button'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toMatchObject({ mode: 'Bank Account', accountId: null });
});

it('asks who paid before what it was paid with', async () => {
  const ui = await render(<Composer onSave={jest.fn()} isEdit={false} />);
  const order = ui.toJSON() ? JSON.stringify(ui.toJSON()) : '';
  expect(order.indexOf('Change split.')).toBeGreaterThan(-1);
  expect(order.indexOf('Change split.')).toBeLessThan(order.indexOf('Paid with'));
});

const aloneSelection = {
  selfKey: 'me',
  payerKey: 'me',
  fullAmount: false,
  participantKeys: ['me'],
  tab: 'equally' as const,
  weights: {},
};

it('offers only your own payment in a group nobody else has joined', async () => {
  const onSelectPayer = jest.fn();
  const ui = await render(
    <SplitChoiceScreen
      people={[{ key: 'me', label: 'You', subtitle: '' }]}
      selection={aloneSelection}
      group={{ name: 'Goa', viewer_can_manage: true }}
      onBack={jest.fn()}
      onSelectPayer={onSelectPayer}
      onMoreOptions={jest.fn()}
    />
  );
  expect(await ui.findByText('You paid. Split equally with everyone who joins.')).toBeTruthy();
  expect(ui.queryByText('You are owed the full amount.')).toBeNull();
  expect(ui.queryByText(/paid, split equally/)).toBeNull();
  expect(ui.queryByText('More options')).toBeNull();
});

// #233 follow-up: only a group's manager can save a split with everyone who
// joins, so nobody else is offered it and then refused at Save.
it('offers no split with the group to someone who cannot manage it', async () => {
  const onSelectPayer = jest.fn();
  const ui = await render(
    <SplitChoiceScreen
      people={[{ key: 'me', label: 'You', subtitle: '' }]}
      selection={aloneSelection}
      group={{ name: 'Goa', viewer_can_manage: false }}
      canChangeGroup
      onBack={jest.fn()}
      onSelectPayer={onSelectPayer}
      onMoreOptions={jest.fn()}
      onAddFriend={jest.fn()}
    />
  );
  expect(await ui.findByText('Nobody to split this with yet')).toBeTruthy();
  expect(ui.getByText(/choose No group or another group/)).toBeTruthy();
  expect(ui.queryByText('You paid. Split equally with everyone who joins.')).toBeNull();
  // Adding a friend would not put them in somebody else's group.
  expect(ui.queryByText('Add a friend')).toBeNull();
});

it('sends someone with no group and no friends to add a friend', async () => {
  const onAddFriend = jest.fn();
  const ui = await render(
    <SplitChoiceScreen
      people={[{ key: 'me', label: 'You', subtitle: '' }]}
      selection={aloneSelection}
      group={null}
      canChangeGroup
      onBack={jest.fn()}
      onSelectPayer={jest.fn()}
      onMoreOptions={jest.fn()}
      onAddFriend={onAddFriend}
    />
  );
  expect(await ui.findByText('Nobody to split this with yet')).toBeTruthy();
  expect(ui.queryByText('You paid. Split equally with everyone who joins.')).toBeNull();
  expect(ui.queryByText('You paid, split equally.')).toBeNull();
  await fireEvent.press(ui.getByText('Add a friend'));
  expect(onAddFriend).toHaveBeenCalledTimes(1);
});

it('still offers the usual choices when there is somebody to split with', async () => {
  const ui = await render(
    <SplitChoiceScreen
      people={[
        { key: 'me', label: 'You', subtitle: '' },
        { key: '3', label: 'Riya', subtitle: '' },
      ]}
      selection={{ ...aloneSelection, participantKeys: ['me', '3'] }}
      group={{ name: 'Goa', viewer_can_manage: false }}
      onBack={jest.fn()}
      onSelectPayer={jest.fn()}
      onMoreOptions={jest.fn()}
    />
  );
  expect(await ui.findByText('You paid, split equally.')).toBeTruthy();
  expect(ui.getByText('More options')).toBeTruthy();
  expect(ui.queryByText('Nobody to split this with yet')).toBeNull();
});

it("says on the expense screen when there is nobody to split with", async () => {
  const ui = await render(
    <AddExpenseModal
      visible
      isEdit={false}
      initialData={initialData}
      accounts={accounts}
      amount="1000"
      onChangeAmount={jest.fn()}
      flowScreen="expense"
      onChangeFlowScreen={jest.fn()}
      personalPayment
      payerLocked={false}
      groups={[]}
      selectedGroup={null}
      selectedGroupId={null}
      isGroupLocked={false}
      people={[{ key: 'me', label: 'You', subtitle: '' }]}
      selection={aloneSelection}
      onSelectGroup={jest.fn()}
      onSelectPayer={jest.fn()}
      onToggleParticipant={jest.fn()}
      onToggleAllParticipants={jest.fn()}
      onChangeAdjustSplitTab={jest.fn()}
      onChangeSplitWeight={jest.fn()}
      onApplySplit={jest.fn()}
      onSave={jest.fn()}
      onClose={jest.fn()}
    />
  );
  expect(await ui.findByLabelText('Change split. Nobody to split with yet.')).toBeTruthy();
});

it('titles the sheet for an edit', async () => {
  const ui = await render(<Composer onSave={jest.fn()} />);
  expect(await ui.findByText('Edit split expense')).toBeTruthy();
  expect(ui.queryByText('New split expense')).toBeNull();
});

it('titles the sheet for a new expense', async () => {
  const ui = await render(<Composer onSave={jest.fn()} isEdit={false} />);
  expect(await ui.findByText('New split expense')).toBeTruthy();
});

it('ticks "split equally" only on the Equally tab, and picking it asks for that tab', async () => {
  const onSelectPayer = jest.fn();
  const people = [
    { key: 'me', label: 'You', subtitle: '' },
    { key: '3', label: 'Riya', subtitle: '' },
    { key: '4', label: 'Kabir', subtitle: '' },
  ];
  const selection = {
    ...aloneSelection,
    participantKeys: ['me', '3', '4'],
    tab: 'unequally' as const,
    weights: { me: '100', '3': '150', '4': '50' },
  };
  const ui = await render(
    <SplitChoiceScreen
      people={people}
      selection={selection}
      onBack={jest.fn()}
      onSelectPayer={onSelectPayer}
      onMoreOptions={jest.fn()}
    />
  );
  const equal = () => ui.findByTestId('split-choice-self_equal');
  expect((await equal()).props.accessibilityState).toMatchObject({ selected: false });

  await fireEvent.press(await equal());
  expect(onSelectPayer).toHaveBeenLastCalledWith('me', false, true);
  await fireEvent.press(await ui.findByTestId('split-choice-self_full'));
  expect(onSelectPayer).toHaveBeenLastCalledWith('me', true, true);
  // Naming who paid keeps the split's shape.
  await fireEvent.press(ui.getByText('Kabir'));
  expect(onSelectPayer).toHaveBeenLastCalledWith('4', false);

  await ui.rerender(
    <SplitChoiceScreen
      people={people}
      selection={{ ...selection, tab: 'equally' }}
      onBack={jest.fn()}
      onSelectPayer={onSelectPayer}
      onMoreOptions={jest.fn()}
    />
  );
  expect((await equal()).props.accessibilityState).toMatchObject({ selected: true });
});

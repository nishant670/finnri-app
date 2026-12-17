import {
  buildTransactionPayload,
  entryToComposerForm,
  saveNewTransaction,
  stepIdempotencyKey,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import {
  billToComposerForm,
  billToSplitSelection,
  buildSplitBillPayload,
} from '@/lib/split-composer';
import { computeSplitShares, isEqualSplit, splitParticipantKeys } from '@/lib/split-preferences';
import { createEntry } from '@/lib/entries';
import { createSubscription } from '@/lib/subscriptions';
import { createCardEMIPlan } from '@/lib/emi-plans';
import { resolveAttachmentForSave } from '@/lib/uploads';
import type { EntryForm } from '@/components/transactions/TransactionFormModal';
import type { SplitBill } from '@/lib/splits';

jest.mock('@/lib/entries', () => ({ createEntry: jest.fn() }));
jest.mock('@/lib/subscriptions', () => ({ createSubscription: jest.fn() }));
jest.mock('@/lib/emi-plans', () => ({ createCardEMIPlan: jest.fn() }));
jest.mock('@/lib/uploads', () => ({ resolveAttachmentForSave: jest.fn() }));

const form = (overrides: Partial<EntryForm> = {}): EntryForm => ({
  title: ' Dinner ',
  amount: '1000.50',
  type: 'Expense',
  mode: 'UPI',
  category: 'Food & Drinks',
  date: '19 September 2026',
  time: '8:30 PM',
  notes: ' Group dinner ',
  tag: 'General',
  currency: 'INR',
  accountId: 2,
  account: 'Bank',
  merchant: ' Cafe ',
  attachment: 'file://receipt.jpg',
  splitEnabled: true,
  splitGroupId: 9,
  splitGroupName: '',
  splitParticipants: [
    { friendId: 3, friendName: 'Riya', shareAmount: '400.25', direction: 'friend_owes_user' },
  ],
  refundableAmount: '',
  refundExpectedOn: '',
  refundReminderEnabled: true,
  emiTenureMonths: '',
  emiRatePct: '',
  emiTotalInstalments: '',
  emiPaidInstalments: '',
  subscriptionEnabled: false,
  subscriptionName: '',
  subscriptionMerchant: '',
  subscriptionCategory: '',
  subscriptionAmount: '',
  subscriptionBillingInterval: '',
  subscriptionNextDueDate: '',
  subscriptionReminderDays: '3',
  subscriptionCancelBeforeDue: false,
  subscriptionCancelOnDate: '',
  subscriptionAutopay: false,
  subscriptionNotes: '',
  ...overrides,
});
const bill = (overrides: Partial<SplitBill> = {}): SplitBill => ({
  id: 7,
  user_id: 1,
  title: 'Dinner',
  total_amount: 1000.5,
  currency: 'INR',
  date: '2026-09-19',
  participants: [
    {
      id: 1,
      user_id: 1,
      bill_id: 7,
      friend_id: 3,
      share_amount: 400.25,
      direction: 'friend_owes_user',
    },
  ],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(resolveAttachmentForSave)
    .mockResolvedValue('https://example.com/uploads/receipt.jpg');
  jest.mocked(createEntry).mockResolvedValue({ id: 20 });
  jest.mocked(createSubscription).mockResolvedValue({ id: 30 } as never);
  jest.mocked(createCardEMIPlan).mockResolvedValue({ id: 40 } as never);
});

it('uses the same complete mapping for Home and an entry-backed split, including refunds', async () => {
  const payload = await buildTransactionPayload(
    'token',
    form({ tag: 'Refundable', refundableAmount: '100', refundExpectedOn: '2026-10-01' }),
    { refundStatus: 'received' }
  );
  expect(payload).toMatchObject({
    title: 'Dinner',
    mode: 'UPI',
    account_id: 2,
    merchant: 'Cafe',
    category: 'Food & Drinks',
    date: '2026-09-19',
    time: '20:30',
    notes: 'Group dinner',
    attachment: 'https://example.com/uploads/receipt.jpg',
    refundable_amount: '100',
    refund_expected_on: '2026-10-01',
    refund_status: 'received',
    split: {
      group_id: 9,
      participants: [{ friend_id: 3, share_amount: '400.25', direction: 'friend_owes_user' }],
    },
  });
  expect(payload.refund_reminder_at).toBeTruthy();
});

it('splits with the group, sending no shares, for a group its owner is alone in', async () => {
  // The server divides it over whoever joins; any stale shares in the form
  // must not reach it.
  const payload = await buildTransactionPayload('token', form({ splitWithGroup: true }));
  expect(payload.split).toEqual({
    group_id: 9,
    notes: 'Group dinner',
    split_with_group: true,
    participants: [],
  });
});

it('splits with named friends when there is no group to split with', async () => {
  const payload = await buildTransactionPayload(
    'token',
    form({ splitWithGroup: true, splitGroupId: null })
  );
  expect(payload.split).not.toHaveProperty('split_with_group');
  expect(payload.split?.participants).toHaveLength(1);
});

it('does not create a transaction if the receipt upload fails', async () => {
  jest.mocked(resolveAttachmentForSave).mockRejectedValueOnce(new Error('Upload failed'));
  await expect(
    saveNewTransaction({ token: 'token', form: form(), account: null, idempotencyKey: 'attempt-1' })
  ).rejects.toThrow('Upload failed');
  expect(createEntry).not.toHaveBeenCalled();
});

describe('event', () => {
  it("leaves the entry's event alone when the form never knew it", async () => {
    // A surface that does not show the field must not take an entry out of
    // its event by saving it.
    const payload = await buildTransactionPayload('token', form());
    expect(payload).not.toHaveProperty('event_id');
  });

  it('sends the chosen event on an expense, and null to take it out', async () => {
    expect((await buildTransactionPayload('token', form({ eventId: 7 }))).event_id).toBe(7);
    expect((await buildTransactionPayload('token', form({ eventId: null }))).event_id).toBeNull();
  });

  it('never sends an event on income', async () => {
    const payload = await buildTransactionPayload('token', form({ type: 'Income', eventId: 7 }));
    expect(payload.event_id).toBeNull();
  });

  it('reads the event back into the edit form', () => {
    expect(entryToComposerForm({ id: 1, type: 'expense', event_id: 7 }).eventId).toBe(7);
    expect(entryToComposerForm({ id: 1, type: 'expense' }).eventId).toBeNull();
  });
});

it('preserves Income and does not send split allocations for an income', async () => {
  const payload = await buildTransactionPayload('token', form({ type: 'Income' }));
  expect(payload.type).toBe('income');
  expect(payload.split).toBeUndefined();
});

it('retries the failed follow-up without repeating a saved entry or EMI conversion', async () => {
  jest
    .mocked(createSubscription)
    .mockRejectedValueOnce(new Error('Subscription failed'))
    .mockResolvedValueOnce({ id: 30 } as never);
  const progress: TransactionSaveProgress = {};
  const args = {
    token: 'token',
    form: form({
      tag: 'EMI',
      emiTenureMonths: '12',
      subscriptionEnabled: true,
      subscriptionName: 'Plan',
      subscriptionBillingInterval: 'monthly',
      subscriptionNextDueDate: '2026-10-19',
    }),
    account: {
      id: 2,
      type: 'credit_card' as const,
      name: 'Card',
      color: '#fff',
      is_default: false,
    },
    idempotencyKey: 'attempt-1',
    progress,
  };
  await expect(saveNewTransaction(args)).rejects.toThrow('Subscription failed');
  await saveNewTransaction(args);
  expect(createEntry).toHaveBeenCalledTimes(1);
  expect(createCardEMIPlan).toHaveBeenCalledTimes(1);
  expect(createSubscription).toHaveBeenCalledTimes(2);
  // Both sends carry one key, so a first one that did land is not made twice.
  expect(jest.mocked(createSubscription).mock.calls.map((call) => call[2])).toEqual([
    'attempt-1:recurring',
    'attempt-1:recurring',
  ]);
});

it('sends no recurring key when the save key leaves no room for one', async () => {
  jest.mocked(createSubscription).mockResolvedValue({ id: 30 } as never);
  expect(stepIdempotencyKey('k'.repeat(118), 'recurring')).toBe(`${'k'.repeat(118)}:recurring`);
  expect(stepIdempotencyKey('k'.repeat(119), 'recurring')).toBeUndefined();
  expect(stepIdempotencyKey(undefined, 'recurring')).toBeUndefined();
});

it('round-trips standalone payment details without an account or personal transaction', () => {
  const payload = buildSplitBillPayload(
    form(),
    9,
    bill().participants,
    'https://example.com/receipt'
  );
  expect(payload).toMatchObject({
    mode: 'UPI',
    category: 'Food & Drinks',
    merchant: 'Cafe',
    tag: 'General',
    time: '20:30',
    attachment: 'https://example.com/receipt',
  });
  expect(payload).not.toHaveProperty('account_id');
  expect(billToComposerForm(bill({ ...payload }))).toMatchObject({
    mode: 'UPI',
    merchant: 'Cafe',
    amount: '1000.5',
    time: '20:30',
  });
  expect(
    entryToComposerForm({
      account_id: 9,
      mode: 'Debit Card',
      tag: 'Refundable',
      refundable_amount: 75,
      refund_expected_on: '2026-10-01',
    })
  ).toMatchObject({
    accountId: 9,
    mode: 'Debit Card',
    refundableAmount: '75',
    refundExpectedOn: '2026-10-01',
  });
});

it.each(['friend_owes_user', 'user_owes_friend'] as const)(
  'reopening an unequal %s split preserves the exact debt to the paise',
  (direction) => {
    const saved = bill();
    saved.participants[0].direction = direction;
    const selection = billToSplitSelection(saved);
    const shares = computeSplitShares({
      amount: saved.total_amount,
      tab: selection.tab,
      keys: splitParticipantKeys(selection),
      weights: selection.weights,
    });
    expect(shares.ok).toBe(true);
    if (!shares.ok) return;
    expect(shares.shares[direction === 'friend_owes_user' ? '3' : 'me']).toBe(400.25);
  }
);

describe('reopening an equal split', () => {
  const share = (friendId: number, amount: number) => ({
    id: friendId,
    user_id: 1,
    bill_id: 7,
    friend_id: friendId,
    share_amount: amount,
    direction: 'friend_owes_user' as const,
  });

  it('reopens ₹300 split four ways as equal, so ₹400 divides into ₹100 each', () => {
    const selection = billToSplitSelection(
      bill({ total_amount: 300, participants: [share(3, 75), share(4, 75), share(5, 75)] })
    );
    expect(selection.tab).toBe('equally');
    const shares = computeSplitShares({
      amount: 400,
      tab: selection.tab,
      keys: splitParticipantKeys(selection),
      weights: selection.weights,
    });
    expect(shares).toEqual({ ok: true, shares: { '3': 100, '4': 100, '5': 100, me: 100 } });
  });

  it.each([
    ['you', [33.33, 33.33]],
    ['a friend', [33.34, 33.33]],
  ])('reopens ₹100 split three ways as equal when %s holds the spare paisa', (_, friends) => {
    const selection = billToSplitSelection(
      bill({ total_amount: 100, participants: [share(3, friends[0]), share(4, friends[1])] })
    );
    expect(selection.tab).toBe('equally');
  });

  it('reopens "owed the full amount" as equal among the friends', () => {
    const selection = billToSplitSelection(
      bill({ total_amount: 100, participants: [share(3, 50), share(4, 50)] })
    );
    expect(selection).toMatchObject({ fullAmount: true, tab: 'equally' });
  });

  it('keeps an uneven split on exact amounts', () => {
    expect(billToSplitSelection(bill()).tab).toBe('unequally');
    expect(
      billToSplitSelection(
        bill({ total_amount: 300, participants: [share(3, 100), share(4, 50), share(5, 75)] })
      ).tab
    ).toBe('unequally');
  });
});

describe('isEqualSplit', () => {
  it('accepts either way the app divides evenly, in any order', () => {
    expect(isEqualSplit(100, [33.33, 33.34, 33.33])).toBe(true);
    // The transaction form rounds each friend and leaves the rest with the payer.
    expect(isEqualSplit(100, [14.26, 14.29, 14.29, 14.29, 14.29, 14.29, 14.29])).toBe(true);
    expect(isEqualSplit(100, [14.28, 14.29, 14.29, 14.28, 14.29, 14.28, 14.29])).toBe(true);
  });

  it('refuses shares that are uneven or do not add up', () => {
    expect(isEqualSplit(100, [33.32, 33.34, 33.34])).toBe(false);
    expect(isEqualSplit(300, [75, 75, 75])).toBe(false);
    expect(isEqualSplit(300, [])).toBe(false);
  });
});

it('refuses changed inputs after a partial save instead of silently reusing a different transaction', async () => {
  jest.mocked(createSubscription).mockRejectedValueOnce(new Error('Try again'));
  const progress: TransactionSaveProgress = {};
  const args = {
    token: 'token',
    account: null,
    idempotencyKey: 'attempt-2',
    progress,
    form: form({
      subscriptionEnabled: true,
      subscriptionBillingInterval: 'monthly',
      subscriptionName: 'Plan',
    }),
  };
  await expect(saveNewTransaction(args)).rejects.toThrow('Try again');
  await expect(
    saveNewTransaction({ ...args, form: { ...args.form, amount: '2000' } })
  ).rejects.toThrow('already been saved');
  expect(createEntry).toHaveBeenCalledTimes(1);
});

describe('a refund that already came back', () => {
  const card = { id: 5, type: 'credit_card', name: 'Amazon ICICI', color: '#000' } as never;
  const purchase = () =>
    form({
      title: 'Groceries',
      merchant: 'Amazon',
      amount: '1510',
      mode: 'Credit Card',
      accountId: 5,
      splitEnabled: false,
      splitParticipants: [],
      attachment: null,
    });

  it('is saved as its own income on the same account, and the purchase keeps its amount', async () => {
    await saveNewTransaction({
      token: 'token',
      form: purchase(),
      account: card,
      idempotencyKey: 'attempt-9',
      refund: { amount: 656, date: '2026-10-02' },
    });
    expect(createEntry).toHaveBeenCalledTimes(2);
    const [, mainPayload, mainKey] = jest.mocked(createEntry).mock.calls[0];
    expect(mainPayload).toMatchObject({ type: 'expense', amount: '1510', account_id: 5 });
    expect(mainKey).toBe('attempt-9');
    const [, refundPayload, refundKey] = jest.mocked(createEntry).mock.calls[1];
    expect(refundPayload).toMatchObject({
      type: 'income',
      category: 'Refund',
      amount: '656',
      account_id: 5,
      mode: 'Credit Card',
      date: '2026-10-02',
      title: 'Refund: Amazon',
    });
    expect(refundKey).toBe('attempt-9:refund');
  });

  it('is not created twice when a retry follows a later failure', async () => {
    const progress: TransactionSaveProgress = {};
    const args = {
      token: 'token',
      form: purchase(),
      account: card,
      idempotencyKey: 'attempt-10',
      refund: { amount: 656 },
      progress,
    };
    await saveNewTransaction(args);
    await saveNewTransaction(args);
    expect(createEntry).toHaveBeenCalledTimes(2);
  });

  it('is skipped when the user turns it off', async () => {
    await saveNewTransaction({
      token: 'token',
      form: purchase(),
      account: card,
      idempotencyKey: 'attempt-11',
      refund: null,
    });
    expect(createEntry).toHaveBeenCalledTimes(1);
  });
});

// Device feedback 2026-11-17: a salary can be saved as recurring income.
it('saves a repeating income as recurring income, untagged', async () => {
  jest.mocked(createEntry).mockResolvedValue({ id: 51 } as never);
  jest.mocked(createSubscription).mockResolvedValue({ id: 31 } as never);
  await saveNewTransaction({
    token: 'token',
    form: form({
      type: 'Income',
      title: 'Salary',
      amount: '85000',
      category: 'Salary',
      mode: 'Bank Account',
      tag: '',
      splitEnabled: false,
      splitParticipants: [],
      attachment: null,
      subscriptionEnabled: true,
      subscriptionName: 'Salary',
      subscriptionBillingInterval: 'monthly',
      subscriptionNextDueDate: '2026-10-19',
      subscriptionReminderDays: '0',
    }),
    account: { id: 2, type: 'bank' as const, name: 'HDFC', color: '#fff', is_default: false },
    idempotencyKey: 'salary-1',
  });
  expect(createSubscription).toHaveBeenLastCalledWith(
    'token',
    expect.objectContaining({
      kind: 'income',
      transaction_tag: 'General',
      purpose_type: 'normal_spend',
      name: 'Salary',
      account_id: 2,
      payment_mode: 'Bank Account',
      reminder_days: 0,
    }),
    'salary-1:recurring'
  );
});

describe('savings goals (B2)', () => {
  it('saves a set-aside as purpose savings with its goal, and never in an event', async () => {
    const payload = await buildTransactionPayload(
      'token',
      form({ tag: 'Savings', category: 'Savings', goalId: 7, eventId: 3, splitEnabled: false })
    );
    expect(payload).toMatchObject({
      tag: 'Savings',
      purpose_type: 'savings',
      goal_id: 7,
      event_id: null,
    });
  });

  it('saves a take-out (income on a goal) as savings too', async () => {
    const payload = await buildTransactionPayload(
      'token',
      form({
        type: 'Income',
        tag: 'General',
        goalId: 7,
        purposeType: 'savings',
        splitEnabled: false,
      })
    );
    expect(payload).toMatchObject({ type: 'income', purpose_type: 'savings', goal_id: 7 });
  });

  it('keeps an investment on its goal, and takes the goal off anything else', async () => {
    const investment = await buildTransactionPayload(
      'token',
      form({ tag: 'Investment', goalId: 7, splitEnabled: false })
    );
    expect(investment.goal_id).toBe(7);
    expect(investment.purpose_type).toBeUndefined();

    const ordinary = await buildTransactionPayload(
      'token',
      form({ tag: 'General', goalId: 7, purposeType: 'savings', splitEnabled: false })
    );
    expect(ordinary).toMatchObject({ goal_id: null, purpose_type: 'normal_spend' });
  });

  it('never saves a split as savings', async () => {
    const payload = await buildTransactionPayload(
      'token',
      form({ tag: 'Savings', goalId: 7, splitEnabled: true })
    );
    expect(payload.purpose_type).toBeUndefined();
    expect(payload.goal_id).toBeNull();
  });

  it('makes a take-out ordinary income again once its goal is removed', async () => {
    const payload = await buildTransactionPayload(
      'token',
      form({ type: 'Income', goalId: null, purposeType: 'savings', splitEnabled: false })
    );
    expect(payload).toMatchObject({ purpose_type: 'normal_spend', goal_id: null });
  });

  it('keeps a linked instalment saved as an investment on its goal', async () => {
    const payload = await buildTransactionPayload(
      'token',
      form({ tag: 'General', goalId: 7, purposeType: 'investment', splitEnabled: false })
    );
    expect(payload.goal_id).toBe(7);
  });

  it('leaves goal and purpose alone on a form that never knew them', async () => {
    const payload = await buildTransactionPayload('token', form());
    expect(payload).not.toHaveProperty('goal_id');
    expect(payload).not.toHaveProperty('purpose_type');
  });

  it('reads the goal back for an edit', () => {
    expect(
      entryToComposerForm({
        id: 1,
        type: 'expense',
        goal_id: 7,
        purpose_type: 'savings',
        tag: 'Savings',
      })
    ).toMatchObject({ goalId: 7, purposeType: 'savings', tag: 'Savings' });
  });
});

it('keeps a take-out whose goal was deleted a take-out when it is edited', async () => {
  const loaded = entryToComposerForm({
    id: 1,
    type: 'income',
    goal_id: null,
    purpose_type: 'savings',
  });
  expect(loaded.goalId).toBeUndefined();
  const payload = await buildTransactionPayload(
    'token',
    form({ ...loaded, type: 'Income', splitEnabled: false })
  );
  expect(payload.purpose_type).toBe('savings');
  expect(payload).not.toHaveProperty('goal_id');
});

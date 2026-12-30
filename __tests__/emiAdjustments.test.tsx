import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import EMIAdjustmentScreen from '@/app/split/emi-adjustments/[id]';
import EMIPlanDetailScreen from '@/app/emi-plans/[id]';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import * as adjustments from '@/lib/emi-adjustments';
import {
  adjustmentLine,
  dueAdjustmentSum,
  type EMIAdjustment,
  type EMIAdjustmentMonth,
} from '@/lib/emi-adjustments';
import {
  emiDueStateLine,
  emiSettleUpPrompt,
  emiToSettle,
  ownerDueRow,
  type EMIPayerDue,
  type EMIPlanPayer,
  type EMIStripItem,
} from '@/lib/emi-payer';
import * as emiPlans from '@/lib/emi-plans';
import type { EMIPlan } from '@/lib/emi-plans';
import { buildFriendSettlementHistory } from '@/lib/friend-settlements';
import type { SplitActivityItem } from '@/lib/splits';
import { activityYourSide } from '@/lib/split-screen-model';

/**
 * Two friends' EMIs against each other: an iPhone on the reader's card that
 * Rahul pays (₹10,000), and a watch on Rahul's that the reader pays (₹1,500).
 */

const mockParams: { current: Record<string, string> } = { current: { id: '5' } };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn() },
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => mockParams.current,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const next: EMIAdjustmentMonth = {
  month: '2027-02',
  they_pay: 10000,
  you_pay: 1500,
  adjusted: 1500,
  net: 8500,
  net_paid_by: 'friend',
};
const adjustment = (over: Partial<EMIAdjustment> = {}): EMIAdjustment => ({
  id: 5,
  status: 'waiting',
  friend_id: 4,
  friend_name: 'Rahul Sharma',
  they_pay: [{ request_id: 9, plan_id: 7, title: 'iPhone', monthly_amount: 10000, months_left: 5 }],
  you_pay: [{ request_id: 12, title: 'Watch', monthly_amount: 1500, months_left: 6 }],
  next,
  ...over,
});

const due = (over: Partial<EMIPayerDue> = {}): EMIPayerDue => ({
  id: 101,
  installment_id: 201,
  seq: 1,
  label: 'EMI 1 of 6',
  pay_by: '2027-02-05',
  amount: 10000,
  billed: true,
  state: 'due',
  paid_amount: 1500,
  pending_amount: 0,
  adjustments: [{ offset_id: 3, amount: 1500, title: 'Watch', can_undo: true }],
  ...over,
});

const payer: EMIPlanPayer = {
  id: 9,
  plan_id: 7,
  group_id: 31,
  friend_id: 4,
  friend_name: 'Rahul Sharma',
  status: 'accepted',
  monthly_amount: 10000,
  first_month_extra: 0,
  pay_by_day: 5,
  reminders_muted: false,
  reach: 'ok',
  total_amount: 60000,
  paid_amount: 1500,
  pending_amount: 0,
  owed_amount: 8500,
  dues: [due()],
};

const plan = {
  id: 7,
  account_id: 3,
  title: 'iPhone',
  principal: 60000,
  annual_rate_pct: 0,
  tenure_months: 6,
  monthly_amount: 10000,
  total_interest: 0,
  currency: 'INR',
  purchased_on: '2027-01-20',
  first_installment: '2027-02-05',
  status: 'active',
  installments: [],
  payer,
  progress: {
    installments_total: 6,
    installments_paid: 1,
    principal_remaining: 50000,
    principal_repaid: 10000,
    blocked_principal: 50000,
    amount_remaining: 50000,
  },
} as unknown as EMIPlan;

beforeEach(() => {
  jest.restoreAllMocks();
  mockParams.current = { id: '5' };
});

describe('the words', () => {
  it('says what adjusting would come to, whoever pays more', () => {
    expect(adjustmentLine(adjustment())).toBe(
      'Rahul would pay you ₹8,500 instead of ₹10,000, and you would pay nothing.'
    );
    expect(
      adjustmentLine(
        adjustment({ next: { ...next, they_pay: 1500, you_pay: 10000, net_paid_by: 'you' } })
      )
    ).toBe('You would pay Rahul ₹8,500 instead of ₹10,000, and they would pay nothing.');
    expect(adjustmentLine(adjustment({ status: 'on' }))).toBe(
      'February: Rahul pays you ₹8,500 (₹10,000 − ₹1,500).'
    );
    expect(adjustmentLine(adjustment({ next: null }))).toContain('It starts with the first month');
  });

  it('shows the sum on an adjusted month, and never calls the adjustment a payment', () => {
    expect(dueAdjustmentSum(due())).toBe('₹10,000 − ₹1,500 Watch = ₹8,500');
    expect(dueAdjustmentSum(due({ adjustments: [] }))).toBeNull();
    expect(ownerDueRow(due(), payer, due()).detail).toBeNull();
    expect(ownerDueRow(due({ paid_amount: 3500 }), payer, due()).detail).toBe('₹2,000 paid so far');
  });

  it('says a month covered whole was adjusted, not paid', () => {
    const covered = due({ amount: 1500, state: 'paid', paid_on: '2027-02-02' });
    expect(emiDueStateLine(covered).text).toBe('Adjusted, nothing to pay');
    expect(emiDueStateLine({ ...covered, amount: 10000, paid_amount: 10000 }).text).toMatch(/^Paid /);
  });
});

describe('settling up with EMIs both ways', () => {
  const item = (over: Partial<EMIStripItem>): EMIStripItem => ({
    key: 'plan-7',
    side: 'owner',
    heading: '',
    title: 'iPhone',
    line: '',
    tone: 'muted',
    needsYou: false,
    groupId: 31,
    friendId: 4,
    owedAmount: 10000,
    payableHere: true,
    ...over,
  });
  const watch = item({ key: 'request-12', side: 'payer', title: 'Watch', owedAmount: 1500 });

  it('names the difference and opens the EMI that is owed', () => {
    const prompt = emiSettleUpPrompt([watch, item({})], 'Rahul Sharma', 0);
    expect(prompt.message).toContain('Rahul owes you ₹10,000 and you owe Rahul ₹1,500.');
    expect(prompt.message).toContain('The difference is ₹8,500, for Rahul to pay.');
    expect(emiToSettle([watch, item({})]).title).toBe('iPhone');
    expect(emiToSettle([item({ owedAmount: 500 }), watch]).title).toBe('Watch');
  });
});

describe('the feed and the friend’s settlements', () => {
  const row = {
    id: 'settlement-1',
    type: 'settlement',
    record_id: 1,
    title: 'EMI adjusted with Rahul',
    date: '2027-02-02',
    amount: 1500,
    direction: 'friend_paid_user',
    status: 'confirmed',
    responded_at: '2027-02-02T04:00:00Z',
    notes: 'Adjusted against Watch. No money moved.',
    emi_offset_id: 3,
    created_at: '2027-02-02T04:00:00Z',
  } as SplitActivityItem;

  it('counts no money either way, and offers no delete', () => {
    expect(activityYourSide(row)).toBeNull();
    const history = buildFriendSettlementHistory([row], 'Rahul Sharma');
    expect([history.received, history.paid, history.count]).toEqual([0, 0, 0]);
    expect(history.sections[0].rows[0]).toEqual(
      expect.objectContaining({
        title: 'EMI adjusted',
        details: 'Adjusted, no money moved',
        recordedByYou: false,
        standing: null,
      })
    );
  });
});

describe('the screens', () => {
  it('answers a friend’s request from its own screen', async () => {
    jest.spyOn(adjustments, 'fetchEMIAdjustments').mockResolvedValue([adjustment()]);
    const answer = jest
      .spyOn(adjustments, 'answerEMIAdjustment')
      .mockResolvedValue([adjustment({ status: 'on' })]);
    await render(
      <AppDialogProvider>
        <EMIAdjustmentScreen />
      </AppDialogProvider>
    );
    expect(await screen.findByText('Rahul asks: adjust your EMIs each month?')).toBeTruthy();
    expect(screen.getByText('iPhone')).toBeTruthy();
    expect(screen.getByText('Watch')).toBeTruthy();
    await fireEvent.press(screen.getByText('Adjust them'));
    await waitFor(() => expect(answer).toHaveBeenCalledWith('test-token', 5, 'accept'));
    expect(await screen.findByText('Your EMIs with Rahul are adjusted')).toBeTruthy();
  });

  it('says so when there is nothing left to answer', async () => {
    jest.spyOn(adjustments, 'fetchEMIAdjustments').mockResolvedValue([]);
    await render(
      <AppDialogProvider>
        <EMIAdjustmentScreen />
      </AppDialogProvider>
    );
    expect(await screen.findByText('Nothing to adjust now')).toBeTruthy();
  });

  it('offers it on the plan, and undoes a month from its row', async () => {
    mockParams.current = { id: '7' };
    jest.spyOn(emiPlans, 'fetchEMIPlan').mockResolvedValue(plan);
    jest
      .spyOn(adjustments, 'fetchEMIAdjustments')
      .mockResolvedValue([adjustment({ id: 0, status: 'available' })]);
    const ask = jest
      .spyOn(adjustments, 'askEMIAdjustment')
      .mockResolvedValue([adjustment({ status: 'asked' })]);
    const undo = jest.spyOn(adjustments, 'undoEMIAdjustmentMonth').mockResolvedValue();
    await render(
      <AppDialogProvider>
        <EMIPlanDetailScreen />
      </AppDialogProvider>
    );
    await fireEvent.press(await screen.findByText('Ask Rahul to adjust'));
    await waitFor(() => expect(ask).toHaveBeenCalledWith('test-token', 4));

    expect(screen.getByText('₹10,000 − ₹1,500 Watch = ₹8,500')).toBeTruthy();
    await fireEvent.press(screen.getByText('Undo this month'));
    expect(undo).not.toHaveBeenCalled(); // asks first
    const buttons = await screen.findAllByText('Undo this month');
    await fireEvent.press(buttons[buttons.length - 1]);
    await waitFor(() => expect(undo).toHaveBeenCalledWith('test-token', 3));
  });
});

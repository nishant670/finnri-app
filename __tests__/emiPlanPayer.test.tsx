import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import EMIPlanDetailScreen from '@/app/emi-plans/[id]';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import * as askSent from '@/lib/ask-sent';
import * as emiPayer from '@/lib/emi-payer';
import type { EMIPayerDue, EMIPlanPayer } from '@/lib/emi-payer';
import * as emiPlans from '@/lib/emi-plans';
import type { EMIPlan } from '@/lib/emi-plans';
import * as splitRemind from '@/lib/split-remind';
import * as splits from '@/lib/splits';

/**
 * The owner's plan screen once a friend pays the EMI back (plan section 2.5):
 * the payer card, the friend's months, and what each month offers.
 */

const mockParams: { current: Record<string, string> } = { current: { id: '7' } };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn() },
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => mockParams.current,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const due = (over: Partial<EMIPayerDue> = {}): EMIPayerDue => ({
  id: 100 + (over.seq ?? 1),
  installment_id: 200 + (over.seq ?? 1),
  seq: 1,
  label: `EMI ${over.seq ?? 1} of 6`,
  pay_by: '2027-02-05',
  amount: 5000,
  billed: true,
  state: 'due',
  paid_amount: 0,
  pending_amount: 0,
  ...over,
});

const payer = (over: Partial<EMIPlanPayer> = {}): EMIPlanPayer => ({
  id: 9,
  plan_id: 7,
  group_id: 31,
  friend_id: 4,
  friend_name: 'Rahul Sharma',
  friend_phone: '98765 43210',
  status: 'accepted',
  monthly_amount: 5000,
  first_month_extra: 0,
  pay_by_day: 5,
  reminders_muted: false,
  reach: 'ok',
  total_amount: 30000,
  paid_amount: 0,
  pending_amount: 0,
  owed_amount: 5000,
  dues: [due({ seq: 1, state: 'overdue', days_overdue: 6 }), due({ seq: 2, state: 'upcoming', billed: false })],
  ...over,
});

const basePlan = {
  id: 7,
  account_id: 3,
  title: 'Phone for mom',
  principal: 30000,
  annual_rate_pct: 0,
  tenure_months: 6,
  monthly_amount: 5000,
  total_interest: 0,
  currency: 'INR',
  purchased_on: '2027-01-20',
  first_installment: '2027-02-05',
  status: 'active',
  installments: [],
  progress: {
    installments_total: 6,
    installments_paid: 0,
    principal_remaining: 30000,
    principal_repaid: 0,
    blocked_principal: 30000,
    amount_remaining: 30000,
    next_due_date: '2027-02-05',
  },
} as unknown as EMIPlan;

const planWith = (over: Partial<EMIPlanPayer> = {}): EMIPlan => ({ ...basePlan, payer: payer(over) });

const renderScreen = () =>
  render(
    <AppDialogProvider>
      <EMIPlanDetailScreen />
    </AppDialogProvider>
  );

describe('EMI plan screen with a friend paying it back', () => {
  let fetchPlan: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    mockParams.current = { id: '7' };
    fetchPlan = jest.spyOn(emiPlans, 'fetchEMIPlan').mockResolvedValue(planWith());
  });

  it('shows who pays, on what terms, and each of their months', async () => {
    await renderScreen();

    expect(await screen.findByTestId('emi-payer-card')).toBeTruthy();
    expect(screen.getByText('Rahul Sharma')).toBeTruthy();
    expect(screen.getByText('Rahul accepted')).toBeTruthy();
    expect(screen.getByText('₹5,000 a month · by the 5th')).toBeTruthy();
    expect(screen.getByText('Rahul’s months')).toBeTruthy();
    expect(screen.getByText('Overdue by 6 days')).toBeTruthy();
    // The card's own schedule is named apart from the friend's.
    expect(screen.getByText('On your card')).toBeTruthy();
  });

  it('offers Mark received only on the month a payment would go to', async () => {
    await renderScreen();
    expect(await screen.findByLabelText('Mark EMI 1 of 6 received')).toBeTruthy();
    expect(screen.queryByLabelText('Mark EMI 2 of 6 received')).toBeNull();
  });

  it('records “received” with how it was paid and an idempotency key', async () => {
    const received = jest.spyOn(emiPayer, 'markEMIDueReceived').mockResolvedValue({
      settlement: { id: 5, status: 'pending' } as splits.SplitSettlement,
      plan: planWith({ pending_amount: 5000, owed_amount: 0 }),
    });
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Mark EMI 1 of 6 received'));
    expect(await screen.findByTestId('emi-payment-sheet')).toBeTruthy();

    // No payment method yet: it is asked for, and nothing is sent.
    const save = screen.getAllByLabelText('Mark received');
    await fireEvent.press(save[save.length - 1]);
    expect(await screen.findByText('Select how it was paid (UPI, Cash, …).')).toBeTruthy();
    expect(received).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('UPI'));
    await fireEvent.press(save[save.length - 1]);

    await waitFor(() => expect(received).toHaveBeenCalledTimes(1));
    const [token, dueId, input, key] = received.mock.calls[0];
    expect(token).toBe('test-token');
    expect(dueId).toBe(101);
    expect(input).toEqual({ amount: 5000, payment_mode: 'upi' });
    expect(key).toMatch(/^emi-due-101-/);
    // Rahul accepted, so the payment waits on their answer.
    expect(await screen.findByText('Waiting on confirmation')).toBeTruthy();
  });

  it('confirms a payment the friend recorded, then reloads the plan', async () => {
    fetchPlan.mockResolvedValue(
      planWith({
        dues: [
          due({
            state: 'claimed',
            pending_amount: 5000,
            pending_settlement: {
              id: 55,
              amount: 5000,
              payment_mode: 'upi',
              recorded_by_viewer: false,
              viewer_can_respond: true,
            },
          }),
        ],
      })
    );
    const decide = jest.spyOn(splits, 'decideSplitSettlement').mockResolvedValue(null);
    await renderScreen();

    expect(await screen.findByText('Rahul says they paid ₹5,000 by UPI')).toBeTruthy();
    const loadsBefore = fetchPlan.mock.calls.length;
    await fireEvent.press(screen.getByLabelText("Confirm Rahul's payment for EMI 1 of 6"));

    await waitFor(() => expect(decide).toHaveBeenCalledWith('test-token', 55, 'confirm'));
    await waitFor(() => expect(fetchPlan.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it('nudges on WhatsApp with the month’s details, then records the nudge', async () => {
    const send = jest.spyOn(splitRemind, 'nudgeFriendAboutEMI').mockResolvedValue('whatsapp');
    const nudged = jest.spyOn(emiPayer, 'markEMIDueNudged').mockResolvedValue(planWith());
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Nudge Rahul on WhatsApp about EMI 1 of 6'));

    await waitFor(() => expect(nudged).toHaveBeenCalledWith('test-token', 101));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        friendName: 'Rahul Sharma',
        label: 'EMI 1 of 6',
        title: 'Phone for mom',
        amount: 5000,
        payBy: '2027-02-05',
        overdue: true,
      }),
      '98765 43210'
    );
  });

  it('asks on Android whether the share sheet sent it, and records only a Yes', async () => {
    jest.spyOn(splitRemind, 'nudgeFriendAboutEMI').mockResolvedValue('unsure');
    const nudged = jest.spyOn(emiPayer, 'markEMIDueNudged').mockResolvedValue(planWith());
    const ask = jest.spyOn(askSent, 'askWhetherSent').mockImplementation(() => {});
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Nudge Rahul on WhatsApp about EMI 1 of 6'));

    await waitFor(() => expect(ask).toHaveBeenCalledWith('test-token', expect.any(Function)));
    expect(nudged).not.toHaveBeenCalled();
    await act(async () => ask.mock.calls[0][1]());
    expect(nudged).toHaveBeenCalledWith('test-token', 101);
  });

  it('records no nudge when nothing was sent', async () => {
    const send = jest.spyOn(splitRemind, 'nudgeFriendAboutEMI').mockResolvedValue('none');
    const nudged = jest.spyOn(emiPayer, 'markEMIDueNudged').mockResolvedValue(planWith());
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Nudge Rahul on WhatsApp about EMI 1 of 6'));

    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(nudged).not.toHaveBeenCalled();
  });

  it('says why reminders do not reach a friend who is not on Finnri, and shares the invite', async () => {
    fetchPlan.mockResolvedValue(
      planWith({
        status: 'pending',
        reach: 'not_on_finnri',
        invite_url: 'https://finnri.app/invite/split/abc',
      })
    );
    const invite = jest.spyOn(splitRemind, 'shareEMIInvite').mockResolvedValue();
    await renderScreen();

    expect(await screen.findAllByText('Rahul is not on Finnri yet')).not.toHaveLength(0);
    await fireEvent.press(screen.getByText('Send invite link'));
    expect(invite).toHaveBeenCalledWith({
      friendName: 'Rahul Sharma',
      title: 'Phone for mom',
      monthlyAmount: 5000,
      rest: null,
      link: 'https://finnri.app/invite/split/abc',
    });
  });

  it('removes the friend after confirming', async () => {
    const remove = jest
      .spyOn(emiPayer, 'removeEMIPlanPayer')
      .mockResolvedValue({ ...basePlan, payer: payer({ status: 'ended', reach: 'ended', dues: [] }) });
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Remove Rahul from this EMI'));

    expect(await screen.findByText('Remove Rahul from this EMI?')).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
    const confirms = screen.getAllByText('Remove');
    await fireEvent.press(confirms[confirms.length - 1]);

    await waitFor(() => expect(remove).toHaveBeenCalledWith('test-token', 7));
    expect(await screen.findByText('Rahul no longer pays this EMI')).toBeTruthy();
    expect(screen.queryByLabelText('Remove Rahul from this EMI')).toBeNull();
  });

  it('offers “Add a payer” in the ⋯ menu of a plan nobody pays back', async () => {
    fetchPlan.mockResolvedValue(basePlan);
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('More options for this plan'));
    await fireEvent.press(await screen.findByLabelText('Add a payer to Phone for mom'));

    expect(await screen.findByTestId('emi-payer-sheet')).toBeTruthy();
    expect(screen.getByText('Who pays this EMI?')).toBeTruthy();
  });

  it('offers “Change who pays” instead once somebody does', async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('More options for this plan'));

    expect(await screen.findByLabelText('Change who pays Phone for mom')).toBeTruthy();
    expect(screen.queryByLabelText('Add a payer to Phone for mom')).toBeNull();
  });
});

describe('foreclosing a plan a friend pays back', () => {
  const planPaidByRahul = { ...basePlan, payer: payer({ counterparty_user_id: 5 }) } as EMIPlan;
  const openDialog = async () => {
    await render(
      <AppDialogProvider>
        <EMIPlanDetailScreen />
      </AppDialogProvider>
    );
    await fireEvent.press(await screen.findByText('Foreclose plan'));
    await screen.findByText('Foreclose this plan?');
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    mockParams.current = { id: '7' };
    jest.spyOn(emiPlans, 'fetchEMIPlan').mockResolvedValue(planPaidByRahul);
  });

  it('starts on keeping their monthly schedule', async () => {
    const foreclose = jest.spyOn(emiPlans, 'forecloseEMIPlan').mockResolvedValue(planPaidByRahul);
    await openDialog();
    expect(screen.getByTestId('foreclose-friend-keep').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByText('Foreclose'));
    await waitFor(() => expect(foreclose).toHaveBeenCalledWith('test-token', 7, 'keep'));
  });

  it('asks for the rest when that is chosen, and forgets it when cancelled', async () => {
    const foreclose = jest.spyOn(emiPlans, 'forecloseEMIPlan').mockResolvedValue(planPaidByRahul);
    await openDialog();
    await fireEvent.press(screen.getByTestId('foreclose-friend-ask_now'));
    await fireEvent.press(screen.getByText('Cancel'));
    await fireEvent.press(screen.getByText('Foreclose plan'));
    expect(screen.getByTestId('foreclose-friend-keep').props.accessibilityState.selected).toBe(true);

    await fireEvent.press(screen.getByTestId('foreclose-friend-ask_now'));
    await fireEvent.press(screen.getByText('Foreclose'));
    await waitFor(() => expect(foreclose).toHaveBeenCalledWith('test-token', 7, 'ask_now'));
  });
});

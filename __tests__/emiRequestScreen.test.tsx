import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import EMIRequestScreen from '@/app/split/emi-requests/[id]';
import { SplitEMIStrip } from '@/components/split/SplitEMIStrip';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import * as emiPayer from '@/lib/emi-payer';
import type { EMIPayerDue, EMIRequest, EMIStripItem } from '@/lib/emi-payer';
import * as splits from '@/lib/splits';

/**
 * The friend's own screen for an EMI they pay back: the request to answer,
 * then the schedule with "I've paid", and the switch for its reminders.
 */

const mockParams: { current: Record<string, string> } = { current: { id: '9' } };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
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

const request = (over: Partial<EMIRequest> = {}): EMIRequest => ({
  id: 9,
  title: 'Phone for mom',
  owner_name: 'Nishant Munjal',
  group_id: 31,
  owner_friend_id: 12,
  status: 'accepted',
  monthly_amount: 5000,
  first_month_extra: 0,
  pay_by_day: 5,
  tenure_months: 6,
  reminders_muted: false,
  total_amount: 30000,
  paid_amount: 0,
  pending_amount: 0,
  owed_amount: 5000,
  dues: [due({ seq: 1 }), due({ seq: 2, state: 'upcoming', billed: false, pay_by: '2027-03-05' })],
  ...over,
});

const renderScreen = () =>
  render(
    <AppDialogProvider>
      <EMIRequestScreen />
    </AppDialogProvider>
  );

describe('the friend’s EMI screen when the plan changed', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockParams.current = { id: '9' };
  });

  it('shows the rest as one amount, not a monthly one', async () => {
    jest.spyOn(emiPayer, 'fetchEMIRequest').mockResolvedValue(
      request({
        dues: [due({ seq: 3, last_seq: 6, label: 'EMI 3 to 6 of 6', amount: 20000, pay_by: '2026-12-30' })],
      })
    );
    await renderScreen();
    expect(await screen.findByText('for EMI 3 to 6 of 6, by 30 Dec')).toBeTruthy();
    expect(screen.queryByText(/a month/)).toBeNull();
  });

  it('lets somebody who was removed still say they paid what they owe', async () => {
    jest.spyOn(emiPayer, 'fetchEMIRequest').mockResolvedValue(
      request({ status: 'ended', responded_at: '2026-12-01T10:00:00Z', dues: [due({ seq: 1 })] })
    );
    await renderScreen();
    expect(await screen.findByLabelText('I\'ve paid EMI 1 of 6')).toBeTruthy();
    expect(screen.getByText(/You still owe ₹5,000 for what was already billed/)).toBeTruthy();
  });

  it('tells somebody who left that the owner marks it received', async () => {
    jest.spyOn(emiPayer, 'fetchEMIRequest').mockResolvedValue(request({ status: 'stopped', dues: [due({ seq: 1 })] }));
    await renderScreen();
    expect(await screen.findByText(/Once you pay, Nishant can mark it received/)).toBeTruthy();
    expect(screen.queryByLabelText('I\'ve paid EMI 1 of 6')).toBeNull();
  });
});

describe('the friend’s EMI screen', () => {
  let fetchRequest: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    mockParams.current = { id: '9' };
    fetchRequest = jest.spyOn(emiPayer, 'fetchEMIRequest').mockResolvedValue(request());
  });

  it('loads the request itself, which is what tells the owner it was seen', async () => {
    await renderScreen();
    expect(await screen.findByTestId('emi-request-card')).toBeTruthy();
    expect(fetchRequest).toHaveBeenCalledWith('test-token', 9);
    expect(screen.getByText('You pay Nishant')).toBeTruthy();
    expect(screen.getByText('Phone for mom')).toBeTruthy();
    expect(screen.getByText('₹5,000 a month · by the 5th')).toBeTruthy();
  });

  it('asks a new request to be accepted, and offers nothing to pay yet', async () => {
    fetchRequest.mockResolvedValue(request({ status: 'pending' }));
    const accept = jest.spyOn(emiPayer, 'acceptEMIRequest').mockResolvedValue(request());
    await renderScreen();

    expect(await screen.findByText('Nishant added you to an EMI')).toBeTruthy();
    expect(screen.queryByLabelText("I've paid EMI 1 of 6")).toBeNull();
    await fireEvent.press(screen.getByLabelText('Accept this EMI'));

    await waitFor(() => expect(accept).toHaveBeenCalledWith('test-token', 9));
    expect(await screen.findByLabelText("I've paid EMI 1 of 6")).toBeTruthy();
    expect(screen.queryByLabelText('Accept this EMI')).toBeNull();
  });

  it('declines only after “Not mine” is confirmed', async () => {
    fetchRequest.mockResolvedValue(request({ status: 'pending' }));
    const decline = jest
      .spyOn(emiPayer, 'declineEMIRequest')
      .mockResolvedValue(request({ status: 'declined', dues: [] }));
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText('Not mine: decline this EMI'));

    expect(await screen.findByText('Not your EMI?')).toBeTruthy();
    expect(decline).not.toHaveBeenCalled();
    const confirms = screen.getAllByText('Not mine');
    await fireEvent.press(confirms[confirms.length - 1]);

    await waitFor(() => expect(decline).toHaveBeenCalledWith('test-token', 9));
    expect(await screen.findByText(/You said this isn’t yours\./)).toBeTruthy();
  });

  it('records “I’ve paid” on the oldest open month, with an idempotency key', async () => {
    const paid = jest.spyOn(emiPayer, 'markEMIDuePaid').mockResolvedValue({
      settlement: { id: 6, status: 'pending' } as splits.SplitSettlement,
      request: request({
        pending_amount: 5000,
        owed_amount: 0,
        dues: [
          due({
            state: 'claimed',
            pending_amount: 5000,
            pending_settlement: { id: 6, amount: 5000, recorded_by_viewer: true, viewer_can_respond: false },
          }),
        ],
      }),
    });
    await renderScreen();
    // Only the month a payment would go to has the button.
    expect(screen.queryByLabelText("I've paid EMI 2 of 6")).toBeNull();
    await fireEvent.press(await screen.findByLabelText("I've paid EMI 1 of 6"));
    expect(await screen.findByTestId('emi-payment-sheet')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cash'));
    await fireEvent.press(screen.getByLabelText('I’ve paid'));

    await waitFor(() => expect(paid).toHaveBeenCalledTimes(1));
    const [token, dueId, input, key] = paid.mock.calls[0];
    expect(token).toBe('test-token');
    expect(dueId).toBe(101);
    expect(input).toEqual({ amount: 5000, payment_mode: 'cash' });
    expect(key).toMatch(/^emi-due-101-/);
    expect(await screen.findByText('Waiting for Nishant to confirm ₹5,000')).toBeTruthy();
  });

  it('lets the friend answer when the owner says the money arrived', async () => {
    fetchRequest.mockResolvedValue(
      request({
        dues: [
          due({
            state: 'claimed',
            pending_amount: 5000,
            pending_settlement: {
              id: 77,
              amount: 5000,
              payment_mode: 'cash',
              recorded_by_viewer: false,
              viewer_can_respond: true,
            },
          }),
        ],
      })
    );
    const decide = jest.spyOn(splits, 'decideSplitSettlement').mockResolvedValue(null);
    await renderScreen();

    expect(await screen.findByText('Nishant says they received ₹5,000 in cash')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Deny: you did not pay EMI 1 of 6'));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('test-token', 77, 'deny'));
  });

  it('stops reminders only after saying the owner is told', async () => {
    const mute = jest.spyOn(emiPayer, 'muteEMIRequest').mockResolvedValue(request({ reminders_muted: true }));
    await renderScreen();
    await fireEvent(await screen.findByLabelText('Stop reminders'), 'valueChange', false);

    expect(await screen.findByText('Stop reminders for this EMI?')).toBeTruthy();
    expect(mute).not.toHaveBeenCalled();
    const confirms = screen.getAllByText('Stop reminders');
    await fireEvent.press(confirms[confirms.length - 1]);

    await waitFor(() => expect(mute).toHaveBeenCalledWith('test-token', 9, true));
    expect(await screen.findByText('Off. Nishant was told.')).toBeTruthy();
  });

  it('says so, with a way to retry, when the request will not load', async () => {
    fetchRequest.mockRejectedValue(new emiPayer.EMIPayerApiError('This EMI request is no longer here.', 404));
    await renderScreen();

    expect(await screen.findByText('This EMI did not load')).toBeTruthy();
    expect(screen.getByText('This EMI request is no longer here.')).toBeTruthy();
    fetchRequest.mockResolvedValue(request());
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('emi-request-card')).toBeTruthy();
  });
});

describe('the Splits tab’s EMIs strip', () => {
  const item = (over: Partial<EMIStripItem> = {}): EMIStripItem => ({
    key: 'plan-7',
    side: 'owner',
    heading: 'Rahul pays you',
    title: 'Phone for mom',
    line: 'EMI 1 of 6 · ₹5,000 · Due 5 Feb',
    tone: 'warning',
    needsYou: false,
    groupId: 31,
    friendId: 4,
    owedAmount: 5000,
    payableHere: true,
    planId: 7,
    ...over,
  });

  it('draws nothing when there is no EMI', async () => {
    await render(<SplitEMIStrip items={[]} onOpen={jest.fn()} />);
    expect(screen.queryByTestId('split-emi-strip')).toBeNull();
  });

  it('is one line that opens both sides, then the one tapped', async () => {
    const onOpen = jest.fn();
    const mine = item({
      key: 'request-3',
      side: 'payer',
      heading: 'Nishant added you to an EMI',
      needsYou: true,
      planId: undefined,
      requestId: 3,
    });
    await render(<SplitEMIStrip items={[mine, item()]} onOpen={onOpen} />);

    expect(screen.getByText('EMIs · 2')).toBeTruthy();
    expect(screen.getByText('1 needs you')).toBeTruthy();
    expect(screen.queryByTestId('split-emi-plan-7')).toBeNull();

    await fireEvent.press(screen.getByLabelText('EMIs · 2, 1 needs you'));
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByText('Nishant added you to an EMI')).toBeTruthy();
    expect(screen.getByText('Needs you')).toBeTruthy();
    expect(screen.getAllByText('Phone for mom · EMI 1 of 6 · ₹5,000 · Due 5 Feb')).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('split-emi-plan-7'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ planId: 7 }));

    await fireEvent.press(screen.getByTestId('split-emi-line'));
    expect(screen.queryByTestId('split-emi-plan-7')).toBeNull();
  });

  it('opens a lone EMI straight away, and names it aloud', async () => {
    const onOpen = jest.fn();
    await render(<SplitEMIStrip items={[item()]} onOpen={onOpen} />);
    expect(screen.queryByText(/needs? you/)).toBeNull();
    await fireEvent.press(
      screen.getByLabelText('EMIs · 1, Rahul pays you, Phone for mom, EMI 1 of 6 · ₹5,000 · Due 5 Feb')
    );
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ planId: 7 }));
  });

  it('draws a lone EMI as its own row under the count, tagged when it needs the reader', async () => {
    await render(<SplitEMIStrip items={[item({ needsYou: true })]} onOpen={jest.fn()} />);
    expect(screen.getByText('EMIs · 1')).toBeTruthy();
    expect(screen.getByText('Rahul pays you')).toBeTruthy();
    expect(screen.getByText('Phone for mom · EMI 1 of 6 · ₹5,000 · Due 5 Feb')).toBeTruthy();
    expect(screen.getByText('Needs you')).toBeTruthy();
    expect(
      screen.getByLabelText(
        'EMIs · 1, 1 needs you, Rahul pays you, Phone for mom, EMI 1 of 6 · ₹5,000 · Due 5 Feb'
      )
    ).toBeTruthy();
  });

  it('counts how many need the reader', async () => {
    await render(
      <SplitEMIStrip
        items={[item({ needsYou: true }), item({ key: 'plan-8', planId: 8, needsYou: true })]}
        onOpen={jest.fn()}
      />
    );
    expect(screen.getByText('2 need you')).toBeTruthy();
  });
});

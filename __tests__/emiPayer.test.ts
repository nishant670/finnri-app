import {
  acceptEMIRequest,
  buildEMIStrip,
  declineEMIRequest,
  dueOpenAmount,
  emiDayLabel,
  emiDueStateLine,
  emiGroupIds,
  emiPayerStatusLine,
  emiReachLine,
  emiSettleUpPrompt,
  emiSignedOwed,
  emisOwedWithFriend,
  emiTermsLine,
  emisDueNow,
  EMIPayerApiError,
  fetchEMIPlansWithPayer,
  fetchEMIRequest,
  fetchEMIRequests,
  firstName,
  forecloseFriendChoices,
  forecloseFriendDefault,
  headlineDue,
  markEMIDueNudged,
  markEMIDuePaid,
  markEMIDueReceived,
  muteEMIRequest,
  emiPaymentKeyFor,
  newEMIPaymentKey,
  ordinalDay,
  ownerDueRow,
  payableDue,
  payerDueRow,
  removeEMIPlanPayer,
  saveEMIPlanPayer,
  withNormalizedPayer,
  type EMIPayerDue,
  type EMIPlanPayer,
  type EMIPlanWithPayer,
  type EMIRequest,
} from '@/lib/emi-payer';
import { forecloseEMIPlan, type EMIPlan } from '@/lib/emi-plans';

/**
 * Friend's EMI, Phase 1 (docs/friend-emi/PLAN_2026-12-02.md): the rules the
 * screens read from. Rahul bought a phone on the reader's card as a 6-month
 * EMI of ₹5,000 and pays it back month by month.
 */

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
  dues: [due()],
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
  dues: [due()],
  ...over,
});

const planWith = (over: Partial<EMIPlanPayer> = {}, plan: Partial<EMIPlan> = {}) =>
  ({ id: 7, title: 'Phone for mom', monthly_amount: 5000, payer: payer(over), ...plan }) as EMIPlanWithPayer;

describe('names and dates', () => {
  it('calls a person by their first name', () => {
    expect(firstName('Rahul Sharma')).toBe('Rahul');
    expect(firstName('  Usha  ')).toBe('Usha');
    expect(firstName('')).toBe('Your friend');
    expect(firstName(null)).toBe('Your friend');
  });

  it('reads a plain date as that calendar day', () => {
    expect(emiDayLabel('2027-02-05')).toBe('5 Feb');
    expect(emiDayLabel('')).toBe('');
    expect(emiDayLabel(undefined)).toBe('');
    expect(emiDayLabel('not a date')).toBe('');
  });

  it('reads a timestamp in the phone’s own time zone', () => {
    const sent = new Date(2027, 1, 6, 1, 15);
    expect(emiDayLabel(sent.toISOString())).toBe('6 Feb');
  });

  it('says a day of the month the way people do', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinalDay)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st',
    ]);
  });

  it('writes the terms in one line', () => {
    expect(emiTermsLine({ monthly_amount: 5000, pay_by_day: 5 })).toBe('₹5,000 a month · by the 5th');
    expect(emiTermsLine({ monthly_amount: 5000, pay_by_day: 22, first_month_extra: 199 })).toBe(
      '₹5,000 a month · by the 22nd · ₹199 extra on the first month'
    );
    expect(emiTermsLine({ monthly_amount: 5000, pay_by_day: 0 })).toBe('₹5,000 a month');
  });
});

describe('which month a payment goes to', () => {
  it('leaves out what is paid and what is waiting on an answer', () => {
    expect(dueOpenAmount(due({ paid_amount: 2000, pending_amount: 1000 }))).toBe(2000);
    expect(dueOpenAmount(due({ paid_amount: 5000 }))).toBe(0);
    expect(dueOpenAmount(due({ paid_amount: 6000 }))).toBe(0);
    expect(dueOpenAmount(due({ amount: 5000.1, paid_amount: 0.05 }))).toBe(5000.05);
  });

  it('is the oldest month still open, whatever order they arrive in', () => {
    const dues = [
      due({ seq: 3, state: 'upcoming' }),
      due({ seq: 1, state: 'paid', paid_amount: 5000 }),
      due({ seq: 2, state: 'overdue' }),
    ];
    expect(payableDue(dues)?.seq).toBe(2);
  });

  it('skips a month whose payment is waiting on Confirm', () => {
    const dues = [
      due({ seq: 1, state: 'claimed', pending_amount: 5000 }),
      due({ seq: 2, state: 'upcoming' }),
    ];
    expect(payableDue(dues)?.seq).toBe(2);
  });

  it('is nothing once every month is covered', () => {
    expect(payableDue([due({ state: 'paid', paid_amount: 5000 })])).toBeNull();
    expect(payableDue([])).toBeNull();
  });
});

describe('the month a summary talks about', () => {
  it('puts a payment the reader has to answer first', () => {
    const dues = [
      due({ seq: 1, state: 'overdue' }),
      due({
        seq: 2,
        state: 'claimed',
        pending_settlement: { id: 5, amount: 5000, recorded_by_viewer: false, viewer_can_respond: true },
      }),
    ];
    expect(headlineDue(dues)?.seq).toBe(2);
  });

  it('otherwise the oldest open month, then one waiting, then the last', () => {
    expect(headlineDue([due({ seq: 2 }), due({ seq: 1, state: 'paid' })])?.seq).toBe(2);
    expect(headlineDue([due({ seq: 1, state: 'paid' }), due({ seq: 2, state: 'claimed' })])?.seq).toBe(2);
    expect(headlineDue([due({ seq: 1, state: 'paid' }), due({ seq: 2, state: 'paid' })])?.seq).toBe(2);
    expect(headlineDue([])).toBeNull();
  });
});

describe('where a month stands', () => {
  it('states it plainly for every state', () => {
    expect(emiDueStateLine(due({ state: 'upcoming' }))).toEqual({ text: '5 Feb', tone: 'muted' });
    expect(emiDueStateLine(due({ state: 'due' }))).toEqual({ text: 'Due 5 Feb', tone: 'warning' });
    expect(emiDueStateLine(due({ state: 'overdue', days_overdue: 6 }))).toEqual({
      text: 'Overdue by 6 days',
      tone: 'negative',
    });
    expect(emiDueStateLine(due({ state: 'overdue', days_overdue: 1 })).text).toBe('Overdue by 1 day');
    expect(emiDueStateLine(due({ state: 'overdue' })).text).toBe('Overdue');
    expect(emiDueStateLine(due({ state: 'claimed' })).text).toBe('Waiting on confirmation');
    expect(emiDueStateLine(due({ state: 'paid', paid_on: '2027-02-04' }))).toEqual({
      text: 'Paid 4 Feb',
      tone: 'positive',
    });
    expect(emiDueStateLine(due({ state: 'paid' })).text).toBe('Paid');
  });
});

describe('why a reminder does not reach the friend', () => {
  it('says nothing when it does', () => {
    expect(emiReachLine('ok', 'Rahul Sharma')).toBeNull();
  });

  it('names the reason without a gendered word', () => {
    expect(emiReachLine('not_on_finnri', 'Rahul Sharma')).toBe('Rahul is not on Finnri yet');
    expect(emiReachLine('not_accepted', 'Rahul Sharma')).toBe('Rahul has not accepted yet');
    expect(emiReachLine('declined', 'Rahul Sharma')).toBe('Rahul said this is not theirs');
    expect(emiReachLine('reminders_off', 'Rahul Sharma')).toBe('Rahul turned reminders off');
    expect(emiReachLine('notifications_off', 'Rahul Sharma')).toBe('Rahul’s notifications are off');
    expect(emiReachLine('stopped', 'Rahul Sharma')).toBe('Rahul left this EMI');
    expect(emiReachLine('ended', 'Rahul Sharma')).toBe('You removed Rahul from this EMI');
  });

  it('gives the payer card one status line', () => {
    const line = (status: EMIPlanPayer['status'], reach: EMIPlanPayer['reach'] = 'ok') =>
      emiPayerStatusLine({ status, reach, friend_name: 'Rahul Sharma' });
    expect(line('accepted')).toBe('Rahul accepted');
    expect(line('pending', 'not_accepted')).toBe('Waiting for Rahul to accept');
    expect(line('pending', 'not_on_finnri')).toBe('Rahul is not on Finnri yet');
    expect(line('declined', 'declined')).toBe('Rahul said this is not theirs');
    expect(line('stopped', 'stopped')).toBe('Rahul left this EMI');
    expect(line('ended', 'ended')).toBe('Rahul no longer pays this EMI');
  });
});

describe('a month on the owner’s plan screen', () => {
  const rahul = { friend_name: 'Rahul Sharma', reach: 'ok' as const, status: 'accepted' as const };

  it('shows that a reminder was seen and keeps the nudge quiet', () => {
    const month = due({
      state: 'due',
      last_reminder: { stage: 'due', sent_at: new Date(2027, 1, 5, 9).toISOString(), seen: true },
    });
    const row = ownerDueRow(month, rahul, month);
    expect(row.line).toBe('Due 5 Feb');
    expect(row.detail).toBe('Reminded 5 Feb · Seen');
    expect(row.canMarkReceived).toBe(true);
    expect(row.canNudge).toBe(true);
    expect(row.nudgeProminent).toBe(false);
  });

  it('makes the nudge the main thing when the reminder was not seen', () => {
    const month = due({
      state: 'due',
      last_reminder: { stage: 'due', sent_at: new Date(2027, 1, 5, 9).toISOString(), seen: false },
      nudged_at: new Date(2027, 1, 6, 9).toISOString(),
    });
    const row = ownerDueRow(month, rahul, month);
    expect(row.detail).toBe('Reminded 5 Feb · Not seen yet · You nudged on 6 Feb');
    expect(row.nudgeProminent).toBe(true);
  });

  it('says why nothing got through when Finnri could not remind', () => {
    const month = due({ state: 'overdue', days_overdue: 3 });
    const row = ownerDueRow(month, { ...rahul, reach: 'not_on_finnri', status: 'pending' }, month);
    expect(row.line).toBe('Overdue by 3 days');
    expect(row.tone).toBe('negative');
    expect(row.detail).toBe('Rahul is not on Finnri yet');
    expect(row.nudgeProminent).toBe(true);
  });

  it('asks the owner to answer when the friend says they paid', () => {
    const month = due({
      state: 'claimed',
      pending_amount: 5000,
      pending_settlement: {
        id: 5,
        amount: 5000,
        payment_mode: 'upi',
        recorded_by_viewer: false,
        viewer_can_respond: true,
      },
    });
    const row = ownerDueRow(month, rahul, null);
    expect(row.line).toBe('Rahul says they paid ₹5,000 by UPI');
    expect(row.canRespond).toBe(true);
    expect(row.canMarkReceived).toBe(false);
    expect(row.canNudge).toBe(false);
  });

  it('waits on the friend when the owner recorded it', () => {
    const month = due({
      state: 'claimed',
      pending_amount: 5000,
      pending_settlement: { id: 5, amount: 5000, recorded_by_viewer: true, viewer_can_respond: false },
    });
    const row = ownerDueRow(month, rahul, null);
    expect(row.line).toBe('Waiting for Rahul to confirm ₹5,000');
    expect(row.canRespond).toBe(false);
  });

  it('offers Mark received only on the month a payment would go to', () => {
    const first = due({ seq: 1, state: 'overdue' });
    const second = due({ seq: 2, state: 'due' });
    expect(ownerDueRow(first, rahul, first).canMarkReceived).toBe(true);
    expect(ownerDueRow(second, rahul, first).canMarkReceived).toBe(false);
  });

  it('shows a part payment and offers nothing on a month that is not due yet', () => {
    const month = due({ state: 'upcoming', paid_amount: 2000 });
    const row = ownerDueRow(month, rahul, month);
    expect(row.detail).toBe('₹2,000 paid so far');
    expect(row.canNudge).toBe(false);
    expect(row.nudgeProminent).toBe(false);
  });

  it('still takes money for a billed month once the friend was removed', () => {
    const month = due({ state: 'overdue', days_overdue: 9 });
    const removed = { ...rahul, status: 'ended' as const, reach: 'ended' as const };
    const row = ownerDueRow(month, removed, month);
    expect(row.canMarkReceived).toBe(true);
    expect(ownerDueRow({ ...month, billed: false }, removed, { ...month, billed: false }).canMarkReceived).toBe(false);
    expect(row.canNudge).toBe(false);
    expect(row.nudgeProminent).toBe(false);
  });
});

describe('a month on the friend’s own screen', () => {
  const mine = { owner_name: 'Nishant Munjal', status: 'accepted' as const };

  it('offers “I’ve paid” on the month a payment would go to', () => {
    const month = due({ state: 'due' });
    expect(payerDueRow(month, mine, month)).toEqual({
      line: 'Due 5 Feb',
      tone: 'warning',
      detail: null,
      canRespond: false,
      canPay: true,
    });
    expect(payerDueRow(due({ seq: 2, state: 'upcoming' }), mine, month).canPay).toBe(false);
  });

  it('offers nothing to pay before the request is accepted', () => {
    const month = due({ state: 'due' });
    expect(payerDueRow(month, { ...mine, status: 'pending' }, month).canPay).toBe(false);
  });

  it('asks the friend to answer when the owner says the money arrived', () => {
    const month = due({
      state: 'claimed',
      pending_settlement: {
        id: 5,
        amount: 5000,
        payment_mode: 'cash',
        recorded_by_viewer: false,
        viewer_can_respond: true,
      },
    });
    const row = payerDueRow(month, mine, null);
    expect(row.line).toBe('Nishant says they received ₹5,000 in cash');
    expect(row.canRespond).toBe(true);
  });

  it('waits on the owner after “I’ve paid”', () => {
    const month = due({
      state: 'claimed',
      pending_settlement: { id: 5, amount: 5000, recorded_by_viewer: true, viewer_can_respond: false },
    });
    expect(payerDueRow(month, mine, null).line).toBe('Waiting for Nishant to confirm ₹5,000');
  });
});

describe('the Splits tab’s EMIs strip', () => {
  it('shows both sides, each with its month', () => {
    const items = buildEMIStrip(
      [request({ id: 3, title: 'Laptop', dues: [due({ state: 'overdue', days_overdue: 2 })] })],
      [planWith()]
    );
    expect(items).toEqual([
      expect.objectContaining({
        key: 'request-3',
        side: 'payer',
        heading: 'You pay Nishant',
        title: 'Laptop',
        line: 'EMI 1 of 6 · ₹5,000 · Overdue by 2 days',
        tone: 'negative',
        needsYou: false,
        requestId: 3,
        friendId: 12,
        groupId: 31,
      }),
      expect.objectContaining({
        key: 'plan-7',
        side: 'owner',
        heading: 'Rahul pays you',
        line: 'EMI 1 of 6 · ₹5,000 · Due 5 Feb',
        planId: 7,
        friendId: 4,
      }),
    ]);
  });

  it('names what is left of a part-paid month, not all of it', () => {
    const [item] = buildEMIStrip([request({ dues: [due({ state: 'due', paid_amount: 1500 })] })], []);
    expect(item.line).toBe('EMI 1 of 6 · ₹3,500 · Due 5 Feb');
  });

  it('puts a request waiting on the reader first', () => {
    const items = buildEMIStrip([request({ id: 3, status: 'pending', dues: [] })], [planWith()]);
    expect(items[0]).toEqual(
      expect.objectContaining({
        heading: 'Nishant added you to an EMI',
        line: '₹5,000 a month for 6 months · Accept if this is right',
        needsYou: true,
      })
    );
  });

  it('puts a payment to confirm ahead of the rest', () => {
    const claimed = due({
      state: 'claimed',
      pending_settlement: { id: 5, amount: 5000, recorded_by_viewer: false, viewer_can_respond: true },
    });
    const items = buildEMIStrip([request()], [planWith({ dues: [claimed] })]);
    expect(items[0].key).toBe('plan-7');
    expect(items[0].line).toBe('EMI 1 of 6 · ₹5,000 · Confirm the payment');
    expect(items[0].needsYou).toBe(true);
  });

  it('says a friend has not accepted, and when it is all paid', () => {
    const waiting = buildEMIStrip([], [planWith({ status: 'pending', reach: 'not_accepted' })]);
    expect(waiting[0].line).toBe('EMI 1 of 6 · ₹5,000 · Due 5 Feb · Waiting for Rahul to accept');

    const done = buildEMIStrip([], [planWith({ owed_amount: 0, dues: [due({ state: 'paid' })] })]);
    expect(done[0]).toEqual(expect.objectContaining({ line: 'All paid', tone: 'positive' }));
  });

  it('drops an arrangement that ended with nothing owed', () => {
    expect(buildEMIStrip([], [planWith({ status: 'ended', owed_amount: 0 })])).toEqual([]);
    expect(buildEMIStrip([], [planWith({ status: 'ended', owed_amount: 5000 })])).toHaveLength(1);
  });

  it('knows which groups hold an EMI', () => {
    const items = buildEMIStrip([request({ group_id: 44 })], [planWith()]);
    expect([...emiGroupIds(items)].sort()).toEqual([31, 44]);
  });
});

describe('a settle-up from a friend’s page', () => {
  const owed = buildEMIStrip(
    [request({ id: 3, owner_friend_id: 4, owed_amount: 2000, title: 'Laptop' })],
    [planWith(), planWith({ friend_id: 8, owed_amount: 0 }, { id: 8 })]
  );

  it('finds the EMIs with money owed between the two', () => {
    expect(emisOwedWithFriend(owed, 4).map((item) => item.key)).toEqual(['request-3', 'plan-7']);
    expect(emisOwedWithFriend(owed, 8)).toEqual([]);
    expect(emisOwedWithFriend(owed, 99)).toEqual([]);
  });

  it('nets them the way a balance is signed', () => {
    // Rahul owes ₹5,000 on one EMI and is owed ₹2,000 on another.
    expect(emiSignedOwed(emisOwedWithFriend(owed, 4))).toBe(3000);
    expect(emiSignedOwed([])).toBe(0);
  });

  it('sends the settle-up to the EMI, and offers the rest when there is any', () => {
    const [plan] = buildEMIStrip([], [planWith()]);
    expect(emiSettleUpPrompt([plan], 'Rahul Sharma', 800)).toEqual({
      title: 'This money is for an EMI',
      message:
        '₹5,000 of what Rahul owes you is for the EMI “Phone for mom”. Record it on the EMI so the month is marked paid.',
      confirmLabel: 'Open the EMI',
      cancelLabel: 'Settle the rest',
    });
    expect(emiSettleUpPrompt([plan], 'Rahul Sharma', 0).cancelLabel).toBe('Not now');
  });

  it('words it from the friend’s side too', () => {
    const [mine] = buildEMIStrip([request()], []);
    expect(emiSettleUpPrompt([mine], 'Nishant Munjal', 0).message).toBe(
      '₹5,000 of what you owe Nishant is for the EMI “Phone for mom”. Record it on the EMI so the month is marked paid.'
    );
  });
});

describe('the API calls', () => {
  const ok = (body: unknown, status = 200) => ({
    ok: true,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const refused = (status: number, body: unknown) => ({
    ok: false,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const fetchMock = () => global.fetch as jest.Mock;
  const lastCall = () => {
    const [url, init] = fetchMock().mock.calls[fetchMock().mock.calls.length - 1];
    return { url: String(url), init: (init ?? {}) as RequestInit & { headers: Record<string, string> } };
  };
  const served = { id: 7, title: 'Phone for mom', payer: { ...payer(), monthly_amount: '5000.00' } };

  beforeEach(() => {
    jest.restoreAllMocks();
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  it('reads the payer’s money as numbers', () => {
    const plan = withNormalizedPayer({
      id: 7,
      payer: {
        ...payer(),
        monthly_amount: '5000.00',
        owed_amount: '5000.00',
        dues: [{ ...due(), amount: '5000.00', paid_amount: '0', pending_amount: '0' }],
      },
    } as unknown as EMIPlan);
    expect(plan.payer?.monthly_amount).toBe(5000);
    expect(plan.payer?.owed_amount).toBe(5000);
    expect(plan.payer?.dues[0].amount).toBe(5000);
    expect(plan.payer?.dues[0].pending_settlement).toBeNull();
    const bare = { id: 7 } as EMIPlan;
    expect(withNormalizedPayer(bare)).toBe(bare);
  });

  it('saves the payer with a PUT on the plan', async () => {
    fetchMock().mockResolvedValue(ok(served));
    const plan = await saveEMIPlanPayer('token', 7, { friend_id: 4, pay_by_day: 5, include_billed: true });
    const { url, init } = lastCall();
    expect(url).toMatch(/\/v1\/emi-plans\/7\/payer$/);
    expect(init.method).toBe('PUT');
    expect(init.headers.Authorization).toBe('Bearer token');
    expect(JSON.parse(init.body as string)).toEqual({ friend_id: 4, pay_by_day: 5, include_billed: true });
    expect(plan.payer?.monthly_amount).toBe(5000);
  });

  it('removes the payer with a DELETE', async () => {
    fetchMock().mockResolvedValue(ok({ id: 7, payer: null }));
    await removeEMIPlanPayer('token', 7);
    expect(lastCall().url).toMatch(/\/v1\/emi-plans\/7\/payer$/);
    expect(lastCall().init.method).toBe('DELETE');
  });

  it('sends an Idempotency-Key with “received”', async () => {
    fetchMock().mockResolvedValue(ok({ settlement: { id: 5, status: 'pending' }, plan: served }, 201));
    const result = await markEMIDueReceived('token', 101, { amount: 5000, payment_mode: 'upi' }, 'emi-due-101-abc');
    const { url, init } = lastCall();
    expect(url).toMatch(/\/v1\/emi-payer-dues\/101\/received$/);
    expect(init.method).toBe('POST');
    expect(init.headers['Idempotency-Key']).toBe('emi-due-101-abc');
    expect(JSON.parse(init.body as string)).toEqual({ amount: 5000, payment_mode: 'upi' });
    expect(result.settlement.id).toBe(5);
    expect(result.plan.payer?.monthly_amount).toBe(5000);
  });

  it('sends an Idempotency-Key with “paid”', async () => {
    fetchMock().mockResolvedValue(ok({ settlement: { id: 6 }, request: request() }, 201));
    const result = await markEMIDuePaid('token', 101, { amount: 5000, payment_mode: 'cash' }, 'emi-due-101-xyz');
    const { url, init } = lastCall();
    expect(url).toMatch(/\/v1\/emi-payer-dues\/101\/paid$/);
    expect(init.headers['Idempotency-Key']).toBe('emi-due-101-xyz');
    expect(result.request.id).toBe(9);
  });

  it('makes a new key for each attempt, named for the month', () => {
    const first = newEMIPaymentKey(101);
    const second = newEMIPaymentKey(101);
    expect(first).toMatch(/^emi-due-101-.{8,}$/);
    expect(second).not.toBe(first);
  });

  it('keeps an unanswered key for its month, and only for its month', () => {
    const held = emiPaymentKeyFor(null, 101);
    expect(held.dueId).toBe(101);
    // The sheet was closed after a send with no answer, then opened again.
    expect(emiPaymentKeyFor(held, 101)).toBe(held);
    // Another month is another payment.
    const other = emiPaymentKeyFor(held, 102);
    expect(other.dueId).toBe(102);
    expect(other.key).not.toBe(held.key);
  });

  it('records a nudge on the month', async () => {
    fetchMock().mockResolvedValue(ok(served));
    await markEMIDueNudged('token', 101);
    expect(lastCall().url).toMatch(/\/v1\/emi-payer-dues\/101\/nudged$/);
    expect(lastCall().init.method).toBe('POST');
  });

  it('loads the friend’s side, and treats a missing list as empty', async () => {
    fetchMock().mockResolvedValueOnce(ok({ requests: [request()] }));
    expect(await fetchEMIRequests('token')).toHaveLength(1);
    expect(lastCall().url).toMatch(/\/v1\/split\/emi-requests\?include=owed$/);

    fetchMock().mockResolvedValueOnce(ok({}));
    expect(await fetchEMIRequests('token')).toEqual([]);

    fetchMock().mockResolvedValueOnce(ok(request()));
    expect((await fetchEMIRequest('token', 9)).title).toBe('Phone for mom');
    expect(lastCall().url).toMatch(/\/v1\/split\/emi-requests\/9$/);
  });

  it('answers a request and switches its reminders', async () => {
    fetchMock().mockResolvedValue(ok(request()));
    await acceptEMIRequest('token', 9);
    expect(lastCall().url).toMatch(/\/v1\/split\/emi-requests\/9\/accept$/);
    await declineEMIRequest('token', 9);
    expect(lastCall().url).toMatch(/\/v1\/split\/emi-requests\/9\/decline$/);
    await muteEMIRequest('token', 9, true);
    expect(lastCall().url).toMatch(/\/v1\/split\/emi-requests\/9\/mute$/);
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ muted: true });
  });

  it('puts a refusal in the app’s own words, keeping the code', async () => {
    fetchMock().mockResolvedValue(refused(409, { error: 'emi_due_already_paid' }));
    const error = await markEMIDuePaid('token', 101, {}, 'key').catch((caught) => caught);
    expect(error).toBeInstanceOf(EMIPayerApiError);
    expect(error.code).toBe('emi_due_already_paid');
    expect(error.status).toBe(409);
    expect(error.message).toBe('This month is already paid, or a payment for it is waiting on an answer.');
  });

  it('shows the server’s own words when a different friend is refused', async () => {
    fetchMock().mockResolvedValue(
      refused(409, {
        error: 'emi_payer_has_history',
        message: 'Rahul already has months on this EMI. Remove them first to add someone else.',
      })
    );
    const error = await saveEMIPlanPayer('token', 7, { friend_id: 8 }).catch((caught) => caught);
    expect(error.code).toBe('emi_payer_has_history');
    expect(error.message).toBe('Rahul already has months on this EMI. Remove them first to add someone else.');
  });

  it('reads the plans a friend pays back as one list', async () => {
    fetchMock().mockResolvedValueOnce(ok([planWith(), { id: 8, title: 'Sofa' }]));
    const plans = await fetchEMIPlansWithPayer('token');
    expect(fetchMock()).toHaveBeenCalledTimes(1);
    expect(lastCall().url).toMatch(/\/v1\/emi-plans\/with-payer$/);
    expect(plans.map((plan) => plan.id)).toEqual([7]);
  });

  it('sends the choice about a friend’s months only when there is one', async () => {
    fetchMock().mockResolvedValue(ok(planWith()));
    await forecloseEMIPlan('token', 7, 'ask_now');
    expect(JSON.parse(String(lastCall().init?.body))).toEqual({ friend_dues: 'ask_now' });
    await forecloseEMIPlan('token', 7);
    expect(lastCall().init?.body).toBeUndefined();
  });
});

describe('foreclosing while a friend still pays', () => {
  const now = new Date(2026, 11, 23);
  const months = [
    due({ seq: 1 }),
    due({ seq: 2, billed: false, state: 'upcoming', pay_by: '2027-01-05' }),
    due({ seq: 3, billed: false, state: 'upcoming', pay_by: '2027-02-05' }),
  ];
  const payer = { ...planWith().payer!, dues: months, counterparty_user_id: 5 };

  it('offers the schedule as it is, or the rest in a week', () => {
    const asked = forecloseFriendChoices(payer, now);
    expect(asked?.question).toBe('What about Rahul’s 2 months still to come (₹10,000)?');
    expect(asked?.choices).toEqual([
      expect.objectContaining({
        value: 'keep',
        detail: 'Rahul pays month by month, as now, until 5 Feb.',
      }),
      expect.objectContaining({ value: 'ask_now', detail: '₹10,000 by 30 Dec. Finnri tells Rahul.' }),
    ]);
  });

  it('says when Finnri cannot tell them', () => {
    const asked = forecloseFriendChoices({ ...payer, counterparty_user_id: null }, now);
    expect(asked?.choices[1].detail).toBe(
      '₹10,000 by 30 Dec. Rahul is not on Finnri yet, so let them know yourself.'
    );
  });

  it('leaves out what was already paid ahead', () => {
    const [first, second, third] = months;
    const partly = { ...payer, dues: [first, { ...second, paid_amount: 5000 }, { ...third, paid_amount: 1000 }] };
    const asked = forecloseFriendChoices(partly, now);
    expect(asked?.question).toBe('What about Rahul’s month still to come (₹4,000)?');
    expect(asked?.choices[1].detail).toBe('₹4,000 by 30 Dec. Finnri tells Rahul.');
  });

  it('keeps the months without asking when they are all paid ahead', () => {
    const paid = { ...payer, dues: months.map((month) => ({ ...month, paid_amount: month.amount })) };
    expect(forecloseFriendChoices(paid, now)).toBeNull();
    expect(forecloseFriendDefault(paid)).toBe('keep');
    expect(forecloseFriendDefault({ ...paid, status: 'ended' })).toBeUndefined();
  });

  it('asks nothing when no month is left, or they are not paying', () => {
    expect(forecloseFriendChoices({ ...payer, dues: [due({ seq: 1 })] }, now)).toBeNull();
    for (const status of ['declined', 'stopped', 'ended'] as const) {
      expect(forecloseFriendChoices({ ...payer, status }, now)).toBeNull();
    }
  });
});

describe('the rest of the EMI, asked for at once', () => {
  const rest = due({ seq: 3, last_seq: 6, label: 'EMI 3 to 6 of 6', amount: 20000, pay_by: '2026-12-30' });

  it('says when it is due, unlike a month still to come', () => {
    expect(emiDueStateLine({ ...rest, state: 'upcoming' }).text).toBe('Due by 30 Dec');
  });

  it('replaces the monthly terms, which are no longer true', () => {
    expect(emiTermsLine({ monthly_amount: 5000, pay_by_day: 5, dues: [rest] })).toBe(
      '₹20,000 for EMI 3 to 6 of 6 · by 30 Dec'
    );
    const [item] = buildEMIStrip([request({ status: 'pending', dues: [rest] })], []);
    expect(item.line).toBe('EMI 3 to 6 of 6 · ₹20,000 · Accept if this is right');
  });
});

describe('an EMI that is over with money still owed', () => {
  const month = due({ state: 'overdue', days_overdue: 2 });

  it('can be paid once removed, if it had been accepted, but not after leaving', () => {
    const mine = { owner_name: 'Nishant Munjal' };
    const accepted = '2026-12-01T10:00:00Z';
    expect(payerDueRow(month, { ...mine, status: 'ended', responded_at: accepted }, month).canPay).toBe(true);
    expect(payerDueRow(month, { ...mine, status: 'ended' }, month).canPay).toBe(false);
    expect(payerDueRow(month, { ...mine, status: 'stopped', responded_at: accepted }, month).canPay).toBe(false);
  });

  it('says so on the strip, and takes a settle-up only where it can be paid', () => {
    const base = { responded_at: '2026-12-01T10:00:00Z', owed_amount: 5000, dues: [month] };
    const items = buildEMIStrip(
      [request({ ...base, id: 3, status: 'ended' }), request({ ...base, id: 4, status: 'stopped' })],
      []
    );
    expect(items.map((item) => item.line)).toEqual([
      'EMI 1 of 6 · ₹5,000 · Overdue by 2 days · Nishant removed you',
      'EMI 1 of 6 · ₹5,000 · Overdue by 2 days · You left this EMI',
    ]);
    expect(emisOwedWithFriend(items, 12).map((item) => item.requestId)).toEqual([3]);
  });
});

describe('what is due now, for Home', () => {
  it('takes one month per EMI, the latest first', () => {
    const found = emisDueNow([
      request({ id: 1, dues: [due({ seq: 1, state: 'due', paid_amount: 2000 })] }),
      request({
        id: 2,
        dues: [due({ seq: 1, state: 'overdue', days_overdue: 3 }), due({ seq: 2, state: 'due' })],
      }),
    ]);
    expect(found.map(({ requestId, amount, detail }) => [requestId, amount, detail])).toEqual([
      [2, 5000, 'Overdue by 3 days'],
      [1, 3000, 'Due today'],
    ]);
  });

  it('leaves out what is not due, waiting on an answer, muted, unanswered or over', () => {
    const late = [due({ state: 'overdue', days_overdue: 3 })];
    expect(
      emisDueNow([
        request({ dues: [due({ state: 'upcoming' })] }),
        request({ dues: [due({ state: 'claimed', pending_amount: 5000 })] }),
        request({ dues: late, reminders_muted: true }),
        request({ dues: late, status: 'pending' }),
        request({ dues: late, status: 'ended' }),
      ])
    ).toEqual([]);
  });
});

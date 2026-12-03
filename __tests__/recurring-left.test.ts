import { describeLeft, formatLastPayment } from '@/components/money/RecurringList';
import { createPressGuard, swipeOutcome, SWIPE_COMMIT_DISTANCE } from '@/components/money/RecurringSwipeRow';
import { cardEMILeft, loanLeft, loanNeedsDetails, loansLeftTotal, type RecurringCardEMI } from '@/lib/recurring';
import type { Subscription } from '@/lib/subscriptions';

const loan = (overrides: Partial<Subscription>): Subscription =>
  ({
    id: 1,
    user_id: 1,
    name: 'Car loan EMI',
    merchant: '',
    category: '',
    amount: 13776,
    currency: 'INR',
    billing_interval: 'monthly',
    next_due_date: '2026-12-04',
    status: 'active',
    reminder_days: 3,
    cancel_before_due: false,
    autopay: false,
    payment_mode: 'Bank Transfer',
    transaction_tag: 'EMI',
    purpose_type: 'loan_repayment',
    notes: '',
    total_instalments: 0,
    instalments_paid: 0,
    days_until_due: 2,
    due_state: 'scheduled',
    created_at: '',
    updated_at: '',
    ...overrides,
  }) as Subscription;

const emi = (overrides: Partial<RecurringCardEMI> = {}): RecurringCardEMI => ({
  plan_id: 7,
  account_id: 3,
  card_name: 'HDFC Millennia',
  title: 'Bed and mattress',
  monthly_amount: 11253,
  next_due_date: '2026-11-09',
  total_instalments: 6,
  instalments_paid: 2,
  ...overrides,
});

describe('what is left on an EMI (P76)', () => {
  it('works out a card EMI from its instalments, as on the board', () => {
    expect(cardEMILeft(emi())).toEqual({ remaining: 4, toGo: 45012, lastDate: '2027-02-09' });
  });

  it('clamps the last date to the end of a short month', () => {
    expect(cardEMILeft(emi({ next_due_date: '2026-11-30', total_instalments: 6, instalments_paid: 2 }))?.lastDate).toBe(
      '2027-02-28'
    );
  });

  it('has nothing to say once every instalment is paid', () => {
    expect(cardEMILeft(emi({ instalments_paid: 6 }))).toBeNull();
  });

  it('counts what is left the way the row does, even when the schedule says otherwise', () => {
    const item = loan({
      amount: 1000,
      total_instalments: 12,
      instalments_paid: 4,
      schedule: { monthly_equivalent: 1000, remaining_instalments: 9, end_date: '2027-08-04' },
    });
    expect(loanLeft(item)).toEqual({ remaining: 8, toGo: 8000, lastDate: '2027-08-04' });
  });

  it('uses the server schedule for a loan that has one', () => {
    const item = loan({
      total_instalments: 36,
      instalments_paid: 30,
      schedule: { monthly_equivalent: 13776, remaining_instalments: 6, end_date: '2027-05-04' },
    });
    expect(loanLeft(item)).toEqual({ remaining: 6, toGo: 82656, lastDate: '2027-05-04' });
    expect(loanNeedsDetails(item)).toBe(false);
  });

  it('asks for details when a loan was saved without its instalments', () => {
    const item = loan({});
    expect(loanLeft(item)).toBeNull();
    expect(loanNeedsDetails(item)).toBe(true);
    expect(loanNeedsDetails(loan({ status: 'cancelled' }))).toBe(false);
  });

  it('adds loans and card EMIs for the Loans & EMIs heading', () => {
    const withDetails = loan({ total_instalments: 10, instalments_paid: 8, amount: 1000 });
    expect(loansLeftTotal([withDetails, loan({})], [emi()])).toBe(2000 + 45012);
  });

  it('words the row like the board', () => {
    const today = new Date(2026, 11, 2);
    expect(formatLastPayment('2027-02-09', today)).toBe('9 Feb');
    expect(formatLastPayment('2028-03-04', today)).toBe('Mar 2028');
    expect(describeLeft({ remaining: 1, toGo: 15667, lastDate: '2026-12-16' })).toBe('last one 16 Dec');
    expect(describeLeft({ remaining: 3, toGo: 900 })).toBe('₹900 to go');
  });
});

describe('swiping a recurring row (P75)', () => {
  it('opens Mark paid to the right and the actions to the left', () => {
    expect(swipeOutcome(SWIPE_COMMIT_DISTANCE, true)).toBe('markPaid');
    expect(swipeOutcome(-SWIPE_COMMIT_DISTANCE, true)).toBe('actions');
  });

  it('does nothing when the drag falls short', () => {
    expect(swipeOutcome(SWIPE_COMMIT_DISTANCE - 1, true)).toBeNull();
    expect(swipeOutcome(-(SWIPE_COMMIT_DISTANCE - 1), true)).toBeNull();
  });

  it('never marks a cancelled item paid', () => {
    expect(swipeOutcome(SWIPE_COMMIT_DISTANCE * 2, false)).toBeNull();
  });
});

describe('the tap guard around a swipe (P75)', () => {
  it('lets an ordinary tap through, even though the pan finalizes after it', () => {
    let now = 1000;
    const pressGuard = createPressGuard(() => now);
    const tapped = jest.fn();
    pressGuard.release();
    pressGuard.guard(tapped)();
    expect(tapped).toHaveBeenCalledTimes(1);
  });

  it('swallows the tap that lands as a swipe is let go, then lets the next one through', () => {
    let now = 1000;
    const pressGuard = createPressGuard(() => now);
    const tapped = jest.fn();
    pressGuard.grab();
    pressGuard.guard(tapped)();
    pressGuard.release();
    now += 100;
    pressGuard.guard(tapped)();
    expect(tapped).not.toHaveBeenCalled();
    now += 400;
    pressGuard.guard(tapped)();
    expect(tapped).toHaveBeenCalledTimes(1);
  });
});

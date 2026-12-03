import type { Account } from '@/lib/accounts';
import type { Subscription } from '@/lib/subscriptions';
import type { RefundableEntry } from '@/lib/refundables';
import {
  buildUpcomingDues,
  formatDueLabel,
  nextCardDueDate,
  sectionDues,
  summariseDueMonth,
  totalUpcomingAmount,
} from '@/lib/upcoming';

const subscription = (overrides: Partial<Subscription>): Subscription =>
  ({
    id: 1,
    user_id: 1,
    name: 'Netflix',
    merchant: 'Netflix',
    category: 'Entertainment',
    amount: 499,
    currency: 'INR',
    billing_interval: 'monthly',
    next_due_date: '2026-08-20',
    status: 'active',
    reminder_days: 3,
    cancel_before_due: false,
    autopay: false,
    payment_mode: 'UPI',
    transaction_tag: '',
    purpose_type: '',
    notes: '',
    days_until_due: 8,
    due_state: 'scheduled',
    created_at: '',
    updated_at: '',
    ...overrides,
  }) as Subscription;

const card = (overrides: Partial<Account>): Account =>
  ({
    id: 10,
    type: 'credit_card',
    name: 'HDFC Regalia',
    color: '#8257E5',
    due_day: 15,
    summary: { outstanding: 12000 },
    ...overrides,
  }) as Account;

const today = new Date(2026, 7, 12); // 12 Aug 2026

describe('nextCardDueDate', () => {
  it('returns this month when the day has not passed', () => {
    expect(nextCardDueDate(15, today)).toEqual(new Date(2026, 7, 15));
  });

  it('returns today when the card falls due today', () => {
    expect(nextCardDueDate(12, today)).toEqual(new Date(2026, 7, 12));
  });

  it('rolls to next month once the day has passed', () => {
    expect(nextCardDueDate(5, today)).toEqual(new Date(2026, 8, 5));
  });

  it('clamps a 31st to the last day of a short month instead of overflowing', () => {
    // September has 30 days: the naive Date(2026, 8, 31) is 1 Oct.
    expect(nextCardDueDate(31, new Date(2026, 8, 20))).toEqual(new Date(2026, 8, 30));
  });

  it('rejects days no month has', () => {
    expect(nextCardDueDate(0, today)).toBeNull();
    expect(nextCardDueDate(32, today)).toBeNull();
    expect(nextCardDueDate(Number.NaN, today)).toBeNull();
  });
});

describe('buildUpcomingDues', () => {
  it('merges subscriptions and cards, soonest first', () => {
    const dues = buildUpcomingDues({
      subscriptions: [subscription({ id: 1, next_due_date: '2026-08-20' })],
      accounts: [card({ id: 10, due_day: 15 })],
      today,
    });

    expect(dues.map((due) => due.key)).toEqual(['card-10', 'subscription-1']);
    expect(dues[0].daysUntil).toBe(3);
    expect(dues[1].daysUntil).toBe(8);
  });

  it('leaves out paused and cancelled subscriptions', () => {
    const dues = buildUpcomingDues({
      subscriptions: [
        subscription({ id: 1, status: 'paused' }),
        subscription({ id: 2, status: 'cancelled' }),
      ],
      accounts: [],
      today,
    });

    expect(dues).toEqual([]);
  });

  it('keeps an overdue subscription however far back it is', () => {
    const dues = buildUpcomingDues({
      subscriptions: [subscription({ id: 1, next_due_date: '2026-06-01' })],
      accounts: [],
      today,
    });

    expect(dues).toHaveLength(1);
    expect(dues[0].state).toBe('overdue');
    expect(dues[0].daysUntil).toBeLessThan(0);
  });

  it('drops anything past the horizon', () => {
    const dues = buildUpcomingDues({
      subscriptions: [subscription({ id: 1, next_due_date: '2026-10-01' })],
      accounts: [],
      today,
      horizonDays: 30,
    });

    expect(dues).toEqual([]);
  });

  it('never reports a credit limit as an amount due', () => {
    const dues = buildUpcomingDues({
      subscriptions: [],
      accounts: [card({ credit_limit: 200000, summary: undefined })],
      today,
    });

    expect(dues[0].amount).toBeNull();
  });

  it('states the outstanding balance a card actually owes', () => {
    const dues = buildUpcomingDues({
      subscriptions: [],
      accounts: [card({ credit_limit: 200000, summary: { outstanding: 12000 } as never })],
      today,
    });

    expect(dues[0].amount).toBe(12000);
  });

  it('ignores accounts that are not credit cards', () => {
    const dues = buildUpcomingDues({
      subscriptions: [],
      accounts: [card({ type: 'bank', due_day: 15 })],
      today,
    });

    expect(dues).toEqual([]);
  });

  it('ignores a card with no due day set', () => {
    const dues = buildUpcomingDues({
      subscriptions: [],
      accounts: [card({ due_day: undefined })],
      today,
    });

    expect(dues).toEqual([]);
  });

  it('labels states off the day count', () => {
    const dues = buildUpcomingDues({
      subscriptions: [
        subscription({ id: 1, next_due_date: '2026-08-12' }),
        subscription({ id: 2, next_due_date: '2026-08-14' }),
        subscription({ id: 3, next_due_date: '2026-09-05' }),
        subscription({ id: 4, next_due_date: '2026-08-10' }),
      ],
      accounts: [],
      today,
    });

    expect(dues.map((due) => due.state)).toEqual(['overdue', 'today', 'soon', 'scheduled']);
  });

  it('totals only the amounts it has', () => {
    const dues = buildUpcomingDues({
      subscriptions: [subscription({ id: 1, amount: 499 })],
      accounts: [card({ summary: undefined })],
      today,
    });

    expect(totalUpcomingAmount(dues)).toBe(499);
  });

  it('shows pending refunds by expected date without mixing them into money due out', () => {
    const refund = {
      id: 23,
      title: 'Security deposit',
      refundable_amount: '5000.00',
      refund_expected_on: '2026-08-14',
      refund_status: 'pending',
    } as RefundableEntry;
    const dues = buildUpcomingDues({
      subscriptions: [subscription({ amount: 499 })],
      accounts: [],
      refundables: [refund],
      today,
    });

    expect(dues.map((due) => due.key)).toEqual(['refund-23', 'subscription-1']);
    expect(dues[0]).toEqual(expect.objectContaining({ kind: 'refund', amount: 5000 }));
    expect(totalUpcomingAmount(dues)).toBe(499);
  });
});

describe('formatDueLabel', () => {
  const label = (nextDue: string) =>
    formatDueLabel(
      buildUpcomingDues({
        subscriptions: [subscription({ next_due_date: nextDue })],
        accounts: [],
        today,
      })[0]
    );

  it('reads in days near the date and in dates further out', () => {
    expect(label('2026-08-12')).toBe('Due today');
    expect(label('2026-08-13')).toBe('Due tomorrow');
    expect(label('2026-08-17')).toBe('Due in 5 days');
    expect(label('2026-08-11')).toBe('1 day overdue');
    expect(label('2026-08-09')).toBe('3 days overdue');
    expect(label('2026-09-05')).toMatch(/^Due 5 Sep/);
  });
});

// 2 Dec device pass: Bills & dues stated everything a card owed, unbilled
// spends included, and listed the card every month whether or not it was paid.
describe('a card with a bill entered', () => {
  const statement = (overrides: object) =>
    ({
      outstanding: 31117,
      current_statement: {
        id: 1,
        statement_date: '2026-07-28',
        due_date: '2026-08-16',
        total_due: 18000,
        minimum_due: 900,
        paid_amount: 0,
        remaining_due: 18000,
        status: 'unpaid',
        is_overdue: false,
        days_to_due: 4,
        ...overrides,
      },
    }) as never;

  it("is due what the bill still asks for, on the bill's date", () => {
    const [due] = buildUpcomingDues({ subscriptions: [], accounts: [card({ summary: statement({}) })], today });
    expect(due).toMatchObject({ amount: 18000, dueDate: '2026-08-16', subtitle: 'Card bill', daysUntil: 4 });
  });

  it('leaves the list once the bill is paid', () => {
    const dues = buildUpcomingDues({
      subscriptions: [],
      accounts: [card({ summary: statement({ paid_amount: 18000, remaining_due: 0, status: 'paid' }) })],
      today,
    });
    expect(dues).toEqual([]);
  });

  // The server's current statement is the newest one entered, however old.
  it('goes back to the due day once a paid bill is behind it', () => {
    const [due] = buildUpcomingDues({
      subscriptions: [],
      accounts: [
        card({
          due_day: 15,
          summary: {
            ...(statement({ due_date: '2026-06-15', paid_amount: 18000, remaining_due: 0, status: 'paid' }) as object),
            outstanding: 9000,
          } as never,
        }),
      ],
      today,
    });
    expect(due).toMatchObject({ amount: 9000, dueDate: '2026-08-15', subtitle: 'Card payment · no bill added' });
  });

  it('says so when a card has no bill and the figure is the ledger\'s', () => {
    const [due] = buildUpcomingDues({ subscriptions: [], accounts: [card({})], today });
    expect(due).toMatchObject({ amount: 12000, subtitle: 'Card payment · no bill added' });
  });
});

describe('sectionDues', () => {
  const dues = buildUpcomingDues({
    subscriptions: [
      subscription({ id: 1, name: 'Rent', next_due_date: '2026-08-10' }), // 2 days late
      subscription({ id: 2, name: 'Gym', next_due_date: '2026-08-15' }), // in 3 days
      subscription({ id: 3, name: 'SIP', next_due_date: '2026-08-14', autopay: true }),
      subscription({ id: 4, name: 'Late autopay', next_due_date: '2026-08-11', autopay: true }),
      subscription({ id: 5, name: 'Broadband', next_due_date: '2026-08-22' }), // in 10 days
      subscription({ id: 6, name: 'Insurance', next_due_date: '2026-09-05' }), // in 24 days
      subscription({ id: 7, name: 'Salary', next_due_date: '2026-08-31', kind: 'income' }),
    ],
    accounts: [],
    today,
  });
  const sections = sectionDues(dues, today);

  it('asks for what is late or due this week, and not for autopay', () => {
    expect(sections.needsYou.map((due) => due.title)).toEqual(['Rent', 'Late autopay', 'Gym']);
    expect(sections.autopay.map((due) => due.title)).toEqual(['SIP']);
  });

  it('folds the rest into a row per week, named by its dates', () => {
    expect(sections.later.map((week) => [week.label, week.dues.map((due) => due.title), week.total])).toEqual([
      ['20 – 26 Aug', ['Broadband'], 499],
      ['3 – 9 Sep', ['Insurance'], 499],
    ]);
  });

  it('keeps money coming in apart', () => {
    expect(sections.comingIn.map((due) => due.title)).toEqual(['Salary']);
  });
});

describe('summariseDueMonth', () => {
  it('counts what is left to pay by the month end and what was paid in it', () => {
    const month = summariseDueMonth({
      subscriptions: [
        subscription({ id: 1, amount: 1000, next_due_date: '2026-08-20' }),
        // Paid on the 5th, so its next date is in September.
        subscription({ id: 2, amount: 2000, next_due_date: '2026-09-05', last_charged_date: '2026-08-05' }),
        // Overdue from July still has to be paid; weekly, so twice more by the 31st.
        subscription({ id: 3, amount: 100, next_due_date: '2026-08-17', billing_interval: 'weekly' }),
        subscription({ id: 4, amount: 50000, next_due_date: '2026-08-31', kind: 'income' }),
        subscription({ id: 5, amount: 700, next_due_date: '2026-08-25', status: 'paused' }),
      ],
      accounts: [],
      today,
    });
    expect(month).toEqual({ label: 'August', leftToPay: 1000 + 300, paid: 2000 });
  });

  it("adds a card's bill, and what was paid towards it", () => {
    const month = summariseDueMonth({
      subscriptions: [],
      accounts: [
        card({
          summary: {
            outstanding: 31117,
            current_statement: { due_date: '2026-08-16', paid_amount: 5000, remaining_due: 13000 },
          } as never,
        }),
      ],
      today,
    });
    expect(month).toMatchObject({ leftToPay: 13000, paid: 5000 });
  });

  it('counts a payment left unmarked for months as one overdue, not every month missed', () => {
    const month = summariseDueMonth({
      subscriptions: [subscription({ amount: 649, next_due_date: '2026-05-30' })],
      accounts: [],
      today,
    });
    // The overdue one, and the one that falls on 30 Aug.
    expect(month.leftToPay).toBe(649 * 2);
  });

  it('keeps what was paid towards this month\'s bill after its date has passed', () => {
    const month = summariseDueMonth({
      subscriptions: [],
      accounts: [
        card({
          due_day: 5,
          summary: {
            outstanding: 4000,
            current_statement: { due_date: '2026-08-05', paid_amount: 12000, remaining_due: 0 },
          } as never,
        }),
      ],
      today,
    });
    // Paid on time; the next bill (5 Sep) is not this month's.
    expect(month).toMatchObject({ leftToPay: 0, paid: 12000 });
  });

  it('stops at the last instalment of a loan', () => {
    const month = summariseDueMonth({
      subscriptions: [
        subscription({
          amount: 500,
          next_due_date: '2026-08-13',
          billing_interval: 'weekly',
          total_instalments: 10,
          instalments_paid: 9,
        }),
      ],
      accounts: [],
      today,
    });
    expect(month.leftToPay).toBe(500);
  });
});

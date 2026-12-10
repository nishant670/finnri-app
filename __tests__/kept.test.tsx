import { fireEvent, render } from '@testing-library/react-native';

import { MonthStrip } from '@/components/home/MonthStrip';
import type { DashboardResponse, DashboardSummary } from '@/lib/insights';
import {
  keptDetail,
  earnedIncome,
  keptFigures,
  keptLine,
  keptSentence,
  previousMonthName,
  previousMonthRange,
  shouldFetchClosedMonth,
} from '@/lib/kept';

/** B1 "Kept so far": ../docs/kept-this-month/PLAN_2026-12-09.md, K1–K6. */
const summary = (values: Partial<DashboardSummary>) =>
  ({
    total_spent: 0,
    total_income: 0,
    daily_average: 0,
    transaction_count: 5,
    ...values,
  }) as DashboardSummary;

const midMonth = new Date(2026, 11, 15);
const dayTwo = new Date(2026, 11, 2);

describe('keptFigures', () => {
  it('K1: counts investments as kept (income − spent) and names them', () => {
    expect(
      keptFigures(
        summary({
          total_income: 60000,
          total_spent: 35000,
          total_invested: 10000,
          money_out: 45000,
        })
      )
    ).toEqual({ amount: 25000, pct: 42, invested: 10000, setAside: 0, over: false });
  });

  it('K2: gives no figure when no income is logged', () => {
    expect(keptFigures(summary({ total_spent: 4000 }))).toBeNull();
  });

  it('K6: spending past income is "over", with no percentage', () => {
    expect(keptFigures(summary({ total_income: 30000, total_spent: 34200.4 }))).toEqual({
      amount: 4200,
      pct: null,
      invested: 0,
      setAside: 0,
      over: true,
    });
  });

  it('a few paise over income reads ₹0 kept, never -₹0', () => {
    const figures = keptFigures(summary({ total_income: 100, total_spent: 100.4 }));
    expect(figures).toMatchObject({ amount: 0, pct: 0, over: false });
    expect(Object.is(figures?.amount, -0)).toBe(false);
  });

  it('rounds to the rupee and the whole percent; zero kept is 0%', () => {
    expect(keptFigures(summary({ total_income: 30000, total_spent: 30000 }))).toMatchObject({
      amount: 0,
      pct: 0,
      over: false,
    });
  });
});

describe('earned income (refunds and statement credits are not a salary)', () => {
  it('K2: a ₹300 cashback with no salary prompts for salary, not "over by ₹19,700"', () => {
    const cashbackOnly = summary({ total_income: 300, total_earned: 0, total_spent: 20000 });
    expect(keptFigures(cashbackOnly)).toBeNull();
    expect(keptLine(cashbackOnly, { today: midMonth })).toEqual({ kind: 'no_income' });
    expect(keptSentence(keptLine(cashbackOnly, { today: midMonth }))).toBe(
      'Log your salary to see what you kept.'
    );
  });

  it('K1: the kept amount still counts refunds; K3: the % is of earned income', () => {
    // ₹50,000 salary + ₹2,000 refund − ₹26,000 spent = ₹26,000 kept, 52% of ₹50,000.
    expect(
      keptFigures(summary({ total_income: 52000, total_earned: 50000, total_spent: 26000 }))
    ).toEqual({ amount: 26000, pct: 52, invested: 0, setAside: 0, over: false });
  });

  it('never reads more than 100% when refunds push kept past earned income', () => {
    // Salary ₹50,000, a ₹2,000 refund, ₹1,000 spent: kept is ₹51,000 of ₹50,000 earned.
    expect(
      keptFigures(summary({ total_income: 52000, total_earned: 50000, total_spent: 1000 }))
    ).toMatchObject({ amount: 51000, pct: 100, over: false });
    // A small earned income beside a large refund.
    expect(
      keptFigures(summary({ total_income: 7500, total_earned: 1000, total_spent: 500 }))
    ).toMatchObject({ amount: 7000, pct: 100, over: false });
  });

  it('falls back to total_income on APIs without total_earned', () => {
    const older = summary({ total_income: 40000, total_spent: 10000 });
    expect(earnedIncome(older)).toBe(40000);
    expect(keptFigures(older)).toMatchObject({ amount: 30000, pct: 75 });
  });

  it('reads total_earned when present, even at 0', () => {
    expect(earnedIncome(summary({ total_income: 500, total_earned: 0 }))).toBe(0);
  });

  it('still fetches last month early on when only refunds came in', () => {
    expect(shouldFetchClosedMonth(summary({ total_income: 800, total_earned: 0 }), dayTwo)).toBe(
      true
    );
    expect(shouldFetchClosedMonth(summary({ total_income: 800, total_earned: 1 }), dayTwo)).toBe(
      false
    );
  });

  it('a closed month leads over a new month that only has a refund', () => {
    const line = keptLine(summary({ total_income: 800, total_earned: 0 }), {
      today: dayTwo,
      previous: summary({ total_income: 60000, total_earned: 60000, total_spent: 45000 }),
      previousMonth: 'November',
    });
    expect(line).toMatchObject({ kind: 'closed_month', month: 'November', amount: 15000, pct: 25 });
  });
});

describe('keptLine', () => {
  it('mid-month shows the month so far', () => {
    expect(
      keptLine(summary({ total_income: 50000, total_spent: 20000 }), { today: midMonth })
    ).toMatchObject({
      kind: 'month',
      amount: 30000,
      pct: 60,
    });
  });

  it('K4: early in a month with no income, the closed month leads', () => {
    const line = keptLine(summary({ total_spent: 800 }), {
      today: dayTwo,
      previous: summary({ total_income: 60000, total_spent: 35000 }),
    });
    expect(line).toMatchObject({ kind: 'closed_month', month: 'November', amount: 25000, pct: 42 });
  });

  it('K4: the first income of the new month ends the closed-month line', () => {
    const line = keptLine(summary({ total_income: 60000, total_spent: 800 }), {
      today: dayTwo,
      previous: summary({ total_income: 60000, total_spent: 35000 }),
    });
    expect(line.kind).toBe('month');
  });

  it('K4: after day 3 the closed month is gone', () => {
    const line = keptLine(summary({}), {
      today: new Date(2026, 11, 4),
      previous: summary({ total_income: 60000, total_spent: 35000 }),
    });
    expect(line.kind).toBe('no_income');
  });

  it('falls back to the prompt when last month had no income either', () => {
    expect(
      keptLine(summary({}), { today: dayTwo, previous: summary({ total_spent: 100 }) }).kind
    ).toBe('no_income');
  });
});

describe('closed-month fetch', () => {
  it('fetches last month only on days 1–3 of a month with no income', () => {
    expect(shouldFetchClosedMonth(summary({}), dayTwo)).toBe(true);
    expect(shouldFetchClosedMonth(summary({ total_income: 1 }), dayTwo)).toBe(false);
    expect(shouldFetchClosedMonth(summary({}), midMonth)).toBe(false);
  });

  it('names last calendar month, across a year end', () => {
    expect(previousMonthRange(dayTwo)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(previousMonthRange(new Date(2027, 0, 1))).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
    expect(previousMonthName(new Date(2027, 0, 1))).toBe('December');
  });

  it('ends February on the 28th, or the 29th in a leap year', () => {
    expect(previousMonthRange(new Date(2027, 2, 2)).end).toBe('2027-02-28');
    expect(previousMonthRange(new Date(2028, 2, 2)).end).toBe('2028-02-29');
  });
});

describe('keptSentence (screen readers)', () => {
  it('reads each state as one sentence', () => {
    expect(keptSentence({ kind: 'no_income' })).toBe('Log your salary to see what you kept.');
    expect(
      keptSentence({ kind: 'month', amount: 25000, pct: 42, invested: 10000, setAside: 0, over: false })
    ).toMatch(/^Kept so far ₹25,000, 42% of your income\. ₹10,000 of it invested\.$/);
    expect(
      keptSentence({
        kind: 'closed_month',
        month: 'November',
        amount: 4200,
        pct: null,
        invested: 0,
        setAside: 0,
        over: true,
      })
    ).toBe('Over income by ₹4,200 in November.');
  });
});

describe('MonthStrip kept line', () => {
  const dashboard = (values: Partial<DashboardSummary>) =>
    ({
      summary: { ...summary(values), spend_change_comparable: false },
      top_categories: [],
      period: { start: '2026-12-01', end: '2026-12-15', comparison_label: '' },
    }) as unknown as DashboardResponse;

  it('K3/K5: reads "Kept so far ₹X · N% of your income" under Spent', async () => {
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ total_income: 60000, total_spent: 35000, total_invested: 10000 })}
        loading={false}
        onPress={jest.fn()}
        today={midMonth}
      />
    );
    expect(screen.getByText(/Kept so far/)).toBeTruthy();
    expect(screen.getByText(/42% of your income/)).toBeTruthy();
    expect(screen.getByText(/of it invested/)).toBeTruthy();
    expect(screen.queryByText(/salary/)).toBeNull();
  });

  it('K2: asks for the salary, and Add income opens the income form', async () => {
    const onAddIncome = jest.fn();
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ total_spent: 4000 })}
        loading={false}
        onPress={jest.fn()}
        onAddIncome={onAddIncome}
        today={midMonth}
      />
    );
    expect(screen.getByText('Log your salary to see what you kept')).toBeTruthy();
    expect(screen.queryByText(/Over income/)).toBeNull();
    fireEvent.press(screen.getByTestId('month-strip-add-income'));
    expect(onAddIncome).toHaveBeenCalledTimes(1);
  });

  it('K6: says "Over income by ₹X"', async () => {
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ total_income: 30000, total_spent: 34200 })}
        loading={false}
        onPress={jest.fn()}
        today={midMonth}
      />
    );
    expect(screen.getByText(/Over income by/)).toBeTruthy();
    expect(screen.queryByText(/% of your income/)).toBeNull();
  });

  it('K4: on the 1st with nothing logged yet, last month still shows', async () => {
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ transaction_count: 0 })}
        previousSummary={summary({ total_income: 60000, total_spent: 35000 })}
        loading={false}
        onPress={jest.fn()}
        today={new Date(2026, 11, 1)}
      />
    );
    expect(screen.getByText(/Nothing logged in/)).toBeTruthy();
    expect(screen.getByText(/You kept/)).toBeTruthy();
  });

  it('puts the kept line in the card label and offers Add income as an action', async () => {
    const onAddIncome = jest.fn();
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ total_spent: 4000 })}
        loading={false}
        onPress={jest.fn()}
        onAddIncome={onAddIncome}
        today={midMonth}
      />
    );
    const card = screen.getByLabelText(/Log your salary to see what you kept\. Open insights\./);
    expect(card.props.accessibilityActions).toEqual([{ name: 'addIncome', label: 'Add income' }]);
    fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName: 'addIncome' } });
    expect(onAddIncome).toHaveBeenCalledTimes(1);
  });

  it('K4: "You kept ₹X in November" on day 2', async () => {
    const screen = await render(
      <MonthStrip
        dashboard={dashboard({ total_spent: 800 })}
        previousSummary={summary({ total_income: 60000, total_spent: 35000 })}
        loading={false}
        onPress={jest.fn()}
        today={dayTwo}
      />
    );
    expect(screen.getByText(/You kept/)).toBeTruthy();
    expect(screen.getByText(/in November/)).toBeTruthy();
  });
});

describe('set aside for goals (B2, D2)', () => {
  it('counts as kept and is named beside investments', () => {
    const figures = keptFigures(
      summary({ total_income: 50000, total_earned: 50000, total_spent: 20000, total_invested: 5000, total_set_aside: 8000 })
    );
    expect(figures).toEqual({ amount: 30000, pct: 60, invested: 5000, setAside: 8000, over: false });
    expect(keptDetail(figures!)).toBe('₹8,000 of it set aside, ₹5,000 invested');
    expect(keptDetail({ invested: 5000, setAside: 0 })).toBe('₹5,000 of it invested');
    expect(keptDetail({ invested: 0, setAside: 0 })).toBe('');
  });
});

describe('keptDetail when more was set aside than kept', () => {
  it('drops "of it"', () => {
    expect(keptDetail({ amount: 5000, over: false, setAside: 8000, invested: 0 })).toBe('₹8,000 set aside');
    expect(keptDetail({ amount: 9000, over: false, setAside: 8000, invested: 0 })).toBe('₹8,000 of it set aside');
  });
});

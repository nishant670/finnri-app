import { fireEvent, render } from '@testing-library/react-native';
import React, { useState } from 'react';

import { InvestmentFigureFields, LoanFigureFields } from '@/components/money/subscriptions/RecurringFigureFields';
import {
  defaultExpectedReturn,
  estimateInvestment,
  estimateLine,
  investedLine,
  monthsUntil,
} from '@/lib/investment-estimate';
import {
  buildRecurringPayload,
  emptyExtraFigures,
  figureText,
  extraFiguresSupported,
  todayISO,
  type RecurringExtraFigures,
  type RecurringFormValues,
} from '@/lib/subscription-form';
import { recurringKindMeta } from '@/lib/recurring';
import type { Subscription } from '@/lib/subscriptions';

describe('the expected return', () => {
  it('is pre-filled by investment type, from the SIP calculator where it has one', () => {
    expect(defaultExpectedReturn('Mutual fund SIP')).toBe(12);
    expect(defaultExpectedReturn('PPF')).toBe(7);
    expect(defaultExpectedReturn('NPS')).toBe(10);
    expect(defaultExpectedReturn('Recurring deposit')).toBe(6.5);
    expect(defaultExpectedReturn('My uncle')).toBeNull();
  });
});

describe('the estimate', () => {
  it('compounds monthly on top of what is in, and counts what goes in', () => {
    expect(monthsUntil('2026-12-11', '2027-11-30')).toBe(12);
    const flat = estimateInvestment({ soFar: 0, monthly: 1000, annualReturnPct: 0, months: 12 });
    expect(flat).toEqual({ putIn: 12000, value: 12000, months: 12 });
    const grown = estimateInvestment({ soFar: 100000, monthly: 5000, annualReturnPct: 12, months: 60 });
    expect(grown.putIn).toBe(400000);
    // ₹1,00,000 at 1% a month for 60 months ≈ ₹1,81,670, plus 60 payments ≈ ₹4,08,348.
    expect(grown.value).toBeGreaterThan(585000);
    expect(grown.value).toBeLessThan(595000);
    const stepped = estimateInvestment({ soFar: 0, monthly: 1000, annualReturnPct: 0, months: 24, stepUpPct: 10 });
    expect(stepped.putIn).toBe(12000 + 13200);
  });

  it('reads as an estimate, never as something Finnri earns', () => {
    const line = estimateLine({ today: '2026-12-11', soFar: 0, monthly: 5000, annualReturnPct: 12, until: '2030-12-31' });
    expect(line).toMatch(/^₹5,000 a month until Dec 2030 at 12% a year could reach about ₹[\d,]+, from ₹2,45,000 put in\. An estimate, not a promise\.$/);
    expect(line).not.toMatch(/Finnri|earn|save/i);
    // Nothing to say without a return, an end date or an amount.
    expect(estimateLine({ today: '2026-12-11', soFar: 0, monthly: 5000, annualReturnPct: null, until: '2030-12-31' })).toBeNull();
    expect(estimateLine({ today: '2026-12-11', soFar: 0, monthly: 5000, annualReturnPct: 12, until: '' })).toBeNull();
  });

  it('says what went in and how many payments were made', () => {
    expect(investedLine(65000, 7, 10)).toBe('₹65,000 put in so far · 7 of 10 paid');
    expect(investedLine(65000, undefined, undefined)).toBe('₹65,000 put in so far');
    expect(investedLine(0, 0, 10)).toBeNull();
  });
});

const values = (over: Partial<RecurringFormValues>): RecurringFormValues =>
  ({
    name: 'PPF', merchant: '', category: '', amount: '12500', interval: 'monthly', nextDueDate: '2027-01-05',
    status: 'active', reminderDays: 3, cancelBeforeDue: false, cancelOnDate: '', autopay: false,
    paymentMode: 'Bank Account', accountID: null, notes: '', formKind: 'investment', startDate: '',
    totalEmis: '', emisPaid: '', loanType: '', lender: '', principal: '', ratePct: '', processingFee: '',
    foreclosurePct: '', platform: '', stepUpPct: '', editing: null, kindMeta: recurringKindMeta.investment,
    ...over,
  }) as RecurringFormValues;

describe('what the form sends', () => {
  const figures = (over: Partial<RecurringExtraFigures>): RecurringExtraFigures => ({ ...emptyExtraFigures(true), ...over });

  it('sends the investment figures, dating "already in" today when no date was picked', () => {
    const payload = buildRecurringPayload(values({ extraFigures: figures({ investedBefore: '1,50,000', expectedReturn: '7.1', investUntil: '2035-03-31' }) }));
    expect(payload).toMatchObject({
      invested_before: 150000, invested_before_on: todayISO(), expected_return_pct: 7.1, invest_until: '2035-03-31',
    });
    // An emptied return clears it.
    expect(buildRecurringPayload(values({ extraFigures: figures({}) }))).toMatchObject({ expected_return_pct: null, invested_before: 0, invested_before_on: '' });
  });

  it("sends a loan's lender figure, and nothing an older API would drop", () => {
    expect(
      buildRecurringPayload(values({ formKind: 'loan', kindMeta: recurringKindMeta.loan, extraFigures: figures({ outstanding: '350000', outstandingOn: '2026-12-11' }) }))
    ).toMatchObject({ outstanding_amount: 350000, outstanding_on: '2026-12-11' });
    const old = buildRecurringPayload(values({ extraFigures: { ...figures({ investedBefore: '100' }), supported: false } }));
    expect(old).not.toHaveProperty('invested_before');
    expect(old).not.toHaveProperty('expected_return_pct');
  });

  it('knows the API keeps the figures when an item carries them', () => {
    expect(extraFiguresSupported([{ id: 1 } as Subscription])).toBe(false);
    expect(extraFiguresSupported([{ id: 1, invested_before: 0 } as Subscription])).toBe(true);
  });
});

function InvestmentHarness({ supported, type, shown = true, soFar }: { supported: boolean; type: string; shown?: boolean; soFar?: number }) {
  const [figures, setFigures] = useState(() => ({ ...emptyExtraFigures(supported), investUntil: '2030-12-31' }));
  // The rows live in a fold that unmounts them when closed; the figures live above it.
  return shown ? (
    <InvestmentFigureFields figures={figures} setFigures={setFigures} investmentType={type} monthly="5000" stepUpPct="" investedSoFar={soFar} />
  ) : null;
}

describe('the form rows', () => {
  it('starts the estimate from what is already in, payments included, when editing', async () => {
    const ui = await render(<InvestmentHarness supported type="Mutual fund SIP" soFar={65000} />);
    const withSoFar = ui.getByTestId('recurring-investment-estimate').props.children as string;
    const fresh = await render(<InvestmentHarness supported type="Mutual fund SIP" />);
    const without = fresh.getByTestId('recurring-investment-estimate').props.children as string;
    expect(withSoFar).not.toEqual(without);
    expect(withSoFar).toMatch(/from ₹[\d,]+ put in/);
    await fresh.unmount();
    await ui.unmount();
  });

  it('keeps a saved zero as a figure', () => {
    expect(figureText(0)).toBe('0');
    expect(figureText(7.1)).toBe('7.1');
    expect(figureText(null)).toBe('');
    expect(figureText(undefined)).toBe('');
  });

  it('pre-fills the return for the type and hides against an older API', async () => {
    const ui = await render(<InvestmentHarness supported type="Mutual fund SIP" />);
    expect(ui.getByTestId('recurring-expected-return').props.value).toBe('12');
    await fireEvent.changeText(ui.getByTestId('recurring-expected-return'), '9');
    expect(ui.getByTestId('recurring-expected-return').props.value).toBe('9');
    // Closing and opening the fold keeps what was typed (the rows remount).
    await ui.rerender(<InvestmentHarness supported type="Mutual fund SIP" shown={false} />);
    await ui.rerender(<InvestmentHarness supported type="Mutual fund SIP" />);
    expect(ui.getByTestId('recurring-expected-return').props.value).toBe('9');
    // Another type does not replace a typed return either.
    await ui.rerender(<InvestmentHarness supported type="PPF" />);
    expect(ui.getByTestId('recurring-expected-return').props.value).toBe('9');
    await ui.unmount();
    const old = await render(<InvestmentHarness supported={false} type="Mutual fund SIP" />);
    expect(old.queryByTestId('recurring-investment-figures')).toBeNull();
    await old.unmount();
  });

  it("asks a loan for the lender's figure first", async () => {
    function LoanHarness() {
      const [figures, setFigures] = useState(() => emptyExtraFigures(true));
      return <LoanFigureFields figures={figures} setFigures={setFigures} />;
    }
    const ui = await render(<LoanHarness />);
    await fireEvent.changeText(ui.getByTestId('recurring-loan-outstanding'), '3,50,000');
    expect(ui.getByTestId('recurring-loan-outstanding').props.value).toBe('350000');
    expect(ui.getByLabelText('Left to repay as on')).toBeTruthy();
  });
});

import type { EMIPlanPayer } from '@/lib/emi-payer';
import {
  billedInstallmentCount,
  emptyPayerDraft,
  includeBilledQuestion,
  payerDraftFrom,
  payerDraftProblem,
  payerInputFromDraft,
  type EMIPayerDraft,
} from '@/lib/emi-payer-form';

/**
 * The "Who pays this EMI?" fields. Saving replaces every term at once, so what
 * the form leaves out matters as much as what it sends.
 */

const draft = (over: Partial<EMIPayerDraft> = {}): EMIPayerDraft => ({
  ...emptyPayerDraft(),
  friendId: 4,
  friendName: 'Rahul Sharma',
  ...over,
});

describe('payerDraftProblem', () => {
  it('lets blank terms through: they follow the card', () => {
    expect(payerDraftProblem(draft())).toBeNull();
  });

  it('names the one thing to fix', () => {
    expect(payerDraftProblem(emptyPayerDraft())).toBe('Pick who is paying this EMI.');
    expect(payerDraftProblem(draft({ monthlyAmount: '0' }))).toBe(
      'The monthly amount has to be more than zero.'
    );
    expect(payerDraftProblem(draft({ payByDay: '0' }))).toBe('The pay-by day has to be between 1 and 31.');
    expect(payerDraftProblem(draft({ payByDay: '32' }))).toBe('The pay-by day has to be between 1 and 31.');
    expect(payerDraftProblem(draft({ payByDay: '5th' }))).toBe('The pay-by day has to be between 1 and 31.');
    expect(payerDraftProblem(draft({ payByDay: ' 31 ' }))).toBeNull();
  });
});

describe('payerInputFromDraft', () => {
  it('sends only the friend when everything follows the card', () => {
    expect(payerInputFromDraft(draft())).toEqual({ friend_id: 4 });
  });

  it('sends the terms that were typed', () => {
    expect(
      payerInputFromDraft(draft({ monthlyAmount: '5,200', firstMonthExtra: '199', payByDay: '7' }), {
        cardMonthlyAmount: 5000,
      })
    ).toEqual({ friend_id: 4, monthly_amount: 5200, first_month_extra: 199, pay_by_day: 7 });
  });

  it('leaves out an amount equal to the card’s, so the server’s exact figure applies', () => {
    expect(payerInputFromDraft(draft({ monthlyAmount: '5000' }), { cardMonthlyAmount: 5000 })).toEqual({
      friend_id: 4,
    });
    // With no card figure to compare against, what was typed is sent.
    expect(payerInputFromDraft(draft({ monthlyAmount: '5000' }))).toEqual({
      friend_id: 4,
      monthly_amount: 5000,
    });
  });

  it('adds the billed months only when the plan has some and the switch is on', () => {
    const on = draft({ includeBilled: true });
    expect(payerInputFromDraft(on, { canIncludeBilled: true })).toEqual({ friend_id: 4, include_billed: true });
    expect(payerInputFromDraft(on, { canIncludeBilled: false })).toEqual({ friend_id: 4 });
    expect(payerInputFromDraft(draft(), { canIncludeBilled: true })).toEqual({ friend_id: 4 });
  });

  it('gives nothing to send while there is a problem', () => {
    expect(payerInputFromDraft(emptyPayerDraft())).toBeNull();
    expect(payerInputFromDraft(draft({ payByDay: '40' }))).toBeNull();
  });
});

describe('payerDraftFrom', () => {
  it('fills the fields from the terms a payer already has', () => {
    const payer = {
      friend_id: 4,
      friend_name: 'Rahul Sharma',
      monthly_amount: 5200,
      first_month_extra: 0,
      pay_by_day: 7,
    } as EMIPlanPayer;
    expect(payerDraftFrom(payer)).toEqual({
      friendId: 4,
      friendName: 'Rahul Sharma',
      monthlyAmount: '5200',
      firstMonthExtra: '',
      payByDay: '7',
      includeBilled: false,
    });
  });

  it('round-trips: unchanged terms are sent back as they were', () => {
    const payer = {
      friend_id: 4,
      friend_name: 'Rahul Sharma',
      monthly_amount: 5200,
      first_month_extra: 199,
      pay_by_day: 7,
    } as EMIPlanPayer;
    expect(payerInputFromDraft(payerDraftFrom(payer), { cardMonthlyAmount: 5000 })).toEqual({
      friend_id: 4,
      monthly_amount: 5200,
      first_month_extra: 199,
      pay_by_day: 7,
    });
  });
});

describe('months the card already billed', () => {
  it('counts every instalment that is no longer scheduled', () => {
    expect(
      billedInstallmentCount([{ status: 'paid' }, { status: 'billed' }, { status: 'scheduled' }])
    ).toBe(2);
    expect(billedInstallmentCount([])).toBe(0);
    expect(billedInstallmentCount(undefined)).toBe(0);
  });

  it('asks about them in the singular and the plural', () => {
    expect(includeBilledQuestion(1, 'Rahul')).toBe('Add the 1 EMI already billed to what Rahul owes?');
    expect(includeBilledQuestion(2, 'Rahul')).toBe('Add the 2 EMIs already billed to what Rahul owes?');
  });
});

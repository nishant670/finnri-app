/** GRW-7: cards and recurring income. Names and fixed labels only. */
import { queuedAnalyticsEvents, resetAnalyticsForTest } from '@/lib/analytics';
import { noteCardPicked, saveAccount, type AccountPayload } from '@/lib/accounts';
import { createSubscription } from '@/lib/subscriptions';

const answer = (ok: boolean) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok,
    status: ok ? 201 : 422,
    json: async () => ({ id: 1 }),
    text: async () => '{}',
  }) as unknown as typeof fetch;
};

const heard = () =>
  queuedAnalyticsEvents().map(({ name, label }) => (label ? `${name} ${label}` : name));

const account = (overrides: Partial<AccountPayload>): AccountPayload => ({
  type: 'credit_card',
  name: 'HDFC Millennia 4321',
  color: '#000000',
  ...overrides,
});

beforeEach(() => {
  resetAnalyticsForTest();
  answer(true);
});

describe('cards', () => {
  it.each([
    ['a credit card', {}, ['card_added credit']],
    ['a debit card', { type: 'debit_card' as const }, ['card_added debit']],
    ['a one-tap card made while saving', { auto_created: true }, ['card_added shortcut']],
    ['a pay-later line', { credit_kind: 'pay_later' as const }, []],
    ['a bank account', { type: 'bank' as const }, []],
  ])('%s', async (_what, overrides, events) => {
    await saveAccount('token', account(overrides));
    expect(heard()).toEqual(events);
  });

  it('says a card came from the catalogue without saying which', async () => {
    await saveAccount('token', account({ card_product_id: 'hdfc-millennia' }));
    expect(heard()).toEqual(['card_added credit', 'card_picked']);
    expect(JSON.stringify(queuedAnalyticsEvents()).toLowerCase()).not.toContain('hdfc');
  });

  it('says nothing about a card that was not saved', async () => {
    answer(false);
    await expect(saveAccount('token', account({ card_product_id: 'x' }))).rejects.toThrow();
    expect(heard()).toEqual([]);
  });

  it.each([
    ['picking a card for an existing one', '', 'hdfc-millennia', ['card_picked']],
    ['changing the pick', 'hdfc-regalia', 'hdfc-millennia', ['card_picked']],
    ['saving the same pick again', 'hdfc-millennia', 'hdfc-millennia', []],
    ['clearing it', 'hdfc-millennia', '', []],
    ['an account with no card', undefined, undefined, []],
  ])('%s', (_what, before, after, events) => {
    noteCardPicked(before, after);
    expect(heard()).toEqual(events);
  });
});

describe('recurring income', () => {
  const payload = { name: 'Salary from Acme', amount: 90000, next_due_date: '2026-12-01' };

  it('counts an income that repeats, with no label', async () => {
    await createSubscription('token', { ...payload, kind: 'income' } as never);
    expect(heard()).toEqual(['recurring_income_created']);
  });

  it('counts a resent save once', async () => {
    const key = 'recurring-key-1';
    await createSubscription('token', { ...payload, kind: 'income' } as never, key);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'Idempotency-Replayed': 'true' }),
      json: async () => ({ id: 1 }),
      text: async () => '{}',
    }) as unknown as typeof fetch;
    await createSubscription('token', { ...payload, kind: 'income' } as never, key);
    expect(heard()).toEqual(['recurring_income_created']);
  });

  it('counts nothing for a payment that repeats, or one that was not saved', async () => {
    await createSubscription('token', { ...payload, kind: 'subscription' } as never);
    await createSubscription('token', payload as never);
    answer(false);
    await expect(createSubscription('token', { ...payload, kind: 'income' } as never)).rejects.toThrow();
    expect(heard()).toEqual([]);
  });
});

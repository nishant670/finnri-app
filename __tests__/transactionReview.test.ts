import { needsTransactionReview, reviewEditParams } from '@/lib/transaction-review';
import type { Transaction } from '@/types/transaction';

const entry = (over: Partial<Transaction>) => ({ category: 'Food', accountId: 1, ...over }) as Transaction;

describe('entries to review', () => {
  it('are the ones without a category or an account', () => {
    expect(needsTransactionReview(entry({}))).toBe(false);
    expect(needsTransactionReview(entry({ category: '' }))).toBe(true);
    expect(needsTransactionReview(entry({ category: 'Uncategorized' }))).toBe(true);
    expect(needsTransactionReview(entry({ accountId: null }))).toBe(true);
  });

  it('open the form on what is missing, category first, with its suggestions', () => {
    expect(reviewEditParams(entry({ category: '', accountId: null }), ['Bills'])).toEqual({
      edit: '1',
      reviewFocus: 'category',
      reviewFields: 'category,account',
      categorySuggestions: '["Bills"]',
    });
    expect(reviewEditParams(entry({ accountId: null }))).toMatchObject({ reviewFocus: 'account' });
  });

  it('open the detail as usual once nothing is missing', () => {
    expect(reviewEditParams(entry({}))).toEqual({});
  });
});

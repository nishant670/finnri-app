import type { Transaction } from '@/types/transaction';

/** What an entry lacks before its figures can be trusted, in the form's names. */
export const reviewFieldsOf = (
  transaction: Pick<Transaction, 'category' | 'accountId'>
): ('category' | 'account')[] => {
  const category = String(transaction.category ?? '').trim().toLowerCase();
  return [
    ...(!category || category === 'uncategorized' ? (['category'] as const) : []),
    ...(transaction.accountId == null ? (['account'] as const) : []),
  ];
};

export const needsTransactionReview = (transaction: Transaction) =>
  reviewFieldsOf(transaction).length > 0;

/** Route params that open an entry's form on what it lacks, instead of its detail. */
export const reviewEditParams = (
  transaction: Pick<Transaction, 'category' | 'accountId'>,
  suggestions: string[] = []
): Record<string, string> => {
  const fields = reviewFieldsOf(transaction);
  if (fields.length === 0) return {};
  return {
    edit: '1',
    reviewFocus: fields[0],
    reviewFields: fields.join(','),
    categorySuggestions: JSON.stringify(suggestions),
  };
};

import {
  accountLinkSuggestions,
  accountLinksSupported,
  accountShortName,
  canLinkAccountType,
  isLinkedAccount,
  linkTargets,
  linkedWays,
  paysFromLabel,
  suggestedPaysFrom,
} from '@/lib/account-links';
import { getAccountSetupItems } from '@/lib/account-display';
import {
  accountPaysThroughMode,
  getAccountsForPaymentMode,
  getPreferredAccountForPaymentMode,
  matchAccountsToHint,
  sharesDefaultWith,
  type Account,
} from '@/lib/accounts';
import { linkPromptConsequence, linkPromptQuestion } from '@/components/accounts/AccountLinkPrompt';
import { buildPaymentRows, paymentAccountDetail } from '@/components/transactions/TransactionPaymentPicker';
import { resolveAccountForEntry } from '@/lib/home-capture';
import { accountKindGroups } from '@/lib/money-overview';
import { describeReceiptBalanceUpdate } from '@/lib/receipt-balance';

const account = (fields: Partial<Account> & Pick<Account, 'id' | 'type' | 'name'>): Account =>
  ({ color: '#000', linked_account_id: null, ...fields }) as Account;

const summary = (running?: number) =>
  ({
    spent_this_month: 0,
    received_this_month: 0,
    entries_this_month: 0,
    lifetime_spent: 0,
    lifetime_received: 0,
    entries_total: 0,
    ...(typeof running === 'number' ? { running_balance: running } : {}),
  }) as Account['summary'];

// The 2 Dec device report: ICICI Bank and its debit card both read ₹1,13,535.
const bank = account({
  id: 1, type: 'bank', name: 'ICICI Bank', provider_id: 'icici', last4: '8992', summary: summary(113535),
});
const debit = account({
  id: 2, type: 'debit_card', name: 'ICICI Bank ••1136', provider_id: 'icici', last4: '1136',
  summary: summary(113535),
});
const upi = account({ id: 3, type: 'upi', name: 'GPay', provider_id: 'gpay', summary: summary() });
const linkedDebit = { ...debit, linked_account_id: 1, summary: summary() };
const linkedUpi = { ...upi, linked_account_id: 1 };

describe('linked ways to pay', () => {
  it('only offers linking against an API that sends the field', () => {
    expect(accountLinksSupported([bank])).toBe(true);
    const older = [{ id: 1, type: 'bank', name: 'ICICI Bank', color: '#000' } as Account];
    expect(accountLinksSupported(older)).toBe(false);
    expect(accountLinkSuggestions([...older, { id: 2, type: 'debit_card', name: 'Debit', color: '#000' } as Account])).toEqual([]);
  });

  it('knows which types can link and what they link to', () => {
    expect(canLinkAccountType('debit_card')).toBe(true);
    expect(canLinkAccountType('upi')).toBe(true);
    expect(canLinkAccountType('wallet')).toBe(false);
    expect(canLinkAccountType('bank')).toBe(false);
    const card = account({ id: 9, type: 'credit_card', name: 'OneCard' });
    expect(linkTargets([bank, debit, upi, card]).map((item) => item.id)).toEqual([1]);
  });

  it('names where a linked account pays from, and what pays from a bank account', () => {
    const accounts = [bank, linkedDebit, linkedUpi];
    expect(isLinkedAccount(linkedDebit)).toBe(true);
    expect(isLinkedAccount(debit)).toBe(false);
    expect(paysFromLabel(linkedDebit, accounts)).toBe('Pays from ICICI Bank ••8992');
    expect(paysFromLabel(bank, accounts)).toBeNull();
    expect(linkedWays(bank, accounts).map((item) => item.id)).toEqual([2, 3]);
    // Digits already in the name are not printed twice.
    expect(accountShortName(debit)).toBe('ICICI Bank ••1136');
  });

  it('guesses the bank account at the same bank, or the only one there is', () => {
    const hdfc = account({ id: 4, type: 'bank', name: 'HDFC Bank', provider_id: 'hdfc' });
    expect(suggestedPaysFrom(debit, [bank, hdfc])?.id).toBe(1);
    // A UPI app is not a bank: with two bank accounts it has to be asked.
    expect(suggestedPaysFrom(upi, [bank, hdfc])).toBeNull();
    expect(suggestedPaysFrom(upi, [bank])?.id).toBe(1);
    // Two accounts at the card's own bank: asked, not guessed.
    const second = account({ id: 5, type: 'bank', name: 'ICICI Salary', provider_id: 'icici' });
    expect(suggestedPaysFrom(debit, [bank, second])).toBeNull();
  });

  it('asks once about each unlinked debit card and UPI account', () => {
    const suggestions = accountLinkSuggestions([bank, debit, upi]);
    expect(suggestions.map(({ way, bank: target }) => [way.id, target?.id])).toEqual([
      [2, 1],
      [3, 1],
    ]);
    expect(accountLinkSuggestions([bank, linkedDebit, linkedUpi])).toEqual([]);
    // Nothing to link to: nothing to ask.
    expect(accountLinkSuggestions([debit, upi])).toEqual([]);
  });

  it('says what linking does to the figures before it is done', () => {
    expect(linkPromptQuestion({ way: debit, bank })).toBe(
      'ICICI Bank ••1136 is a debit card. Does it pay from ICICI Bank ••8992?'
    );
    expect(linkPromptConsequence({ way: debit, bank })).toBe(
      'Linking removes its own ₹1,13,535, so the money is counted once.'
    );
    const emptyBank = { ...bank, summary: summary() };
    expect(linkPromptConsequence({ way: debit, bank: emptyBank })).toBe(
      'Its ₹1,13,535 balance moves to ICICI Bank ••8992.'
    );
    expect(linkPromptQuestion({ way: upi, bank: null })).toBe(
      'GPay is a UPI account. Which bank account does it pay from?'
    );
  });
});

describe('Money totals with linked accounts', () => {
  it('counts the bank balance once', () => {
    const before = accountKindGroups([bank, debit]).find((group) => group.key === 'bank');
    expect(before?.amount).toBe(227070);
    const after = accountKindGroups([bank, linkedDebit]).find((group) => group.key === 'bank');
    expect(after?.amount).toBe(113535);
  });

  it('does not let a linked UPI account hide the wallets total', () => {
    const wallet = account({ id: 6, type: 'wallet', name: 'Paytm', summary: summary(500) });
    expect(accountKindGroups([bank, wallet, upi]).find((group) => group.key === 'wallets')?.amount).toBeNull();
    expect(accountKindGroups([bank, wallet, linkedUpi]).find((group) => group.key === 'wallets')?.amount).toBe(500);
  });
});

describe('Paid with and debit cards', () => {
  it('lists a debit card under Bank Account, after the bank accounts', () => {
    expect(accountPaysThroughMode(debit, 'Bank Account')).toBe(true);
    expect(accountPaysThroughMode(debit, 'Credit Card')).toBe(false);
    expect(accountPaysThroughMode(upi, 'UPI')).toBe(true);
    expect(getAccountsForPaymentMode([debit, upi, bank], 'Bank Account').map((item) => item.id)).toEqual([1, 2]);
    expect(getPreferredAccountForPaymentMode([debit, bank], 'Bank Account')?.id).toBe(1);
    expect(getPreferredAccountForPaymentMode([{ ...debit, is_default: true }, bank], 'Bank Account')?.id).toBe(2);
  });

  it('keeps a picked debit card on a Bank Account entry', () => {
    const form = { mode: 'Bank Account', accountId: 2 } as never;
    expect(resolveAccountForEntry([bank, debit], form)?.id).toBe(2);
  });

  it('matches a hint to a debit card by its last digits', () => {
    const matches = matchAccountsToHint({ mode: 'Bank Account', accountHint: 'debit card ending 1136' }, [bank, debit]);
    expect(matches[0]?.account.id).toBe(2);
  });

  it('says a row is a debit card and where it pays from', () => {
    const accounts = [bank, linkedDebit, linkedUpi];
    expect(paymentAccountDetail(linkedDebit, accounts)).toBe('Debit card from ICICI Bank ••8992');
    expect(paymentAccountDetail(linkedUpi, accounts)).toBe('from ICICI Bank ••8992');
    expect(paymentAccountDetail(debit, [bank, debit])).toBe('Debit card');
    expect(paymentAccountDetail(bank, accounts)).toBe('');

    const rows = buildPaymentRows({
      modes: ['Cash', 'Bank Account', 'UPI'],
      accounts,
      selectedMode: 'Bank Account',
      selectedAccountId: 2,
      showAccounts: true,
    });
    const debitRow = rows.find((row) => row.kind === 'option' && row.account?.id === 2);
    expect(debitRow).toMatchObject({ mode: 'Bank Account', selected: true, caption: 'Debit card from ICICI Bank ••8992' });
  });

  it('shares one default between a bank account and a debit card, and no further', () => {
    const card = account({ id: 9, type: 'credit_card', name: 'OneCard' });
    expect(sharesDefaultWith(bank, debit)).toBe(true);
    expect(sharesDefaultWith(bank, card)).toBe(false);
    expect(sharesDefaultWith(upi, bank)).toBe(false);
    const other = account({ id: 10, type: 'other', name: 'Misc' });
    expect(sharesDefaultWith(other, account({ id: 11, type: 'other', name: 'More' }))).toBe(true);
    expect(sharesDefaultWith(other, bank)).toBe(false);
  });
});

describe('a linked account has no balance to ask for', () => {
  it('drops the balance step from its setup list', () => {
    expect(getAccountSetupItems(debit).map((item) => item.key)).toContain('balance');
    expect(getAccountSetupItems(linkedDebit).map((item) => item.key)).not.toContain('balance');
  });

  it('does not offer to track a balance printed on its receipt', () => {
    const entry = { type: 'expense', amount: 100 };
    expect(describeReceiptBalanceUpdate(upi, 5000, entry)).not.toBeNull();
    expect(describeReceiptBalanceUpdate(linkedUpi, 5000, entry)).toBeNull();
  });
});

describe('describeLinkedMonth', () => {
  it('explains what a linked card moved, or says nothing', () => {
    const { describeLinkedMonth } = jest.requireActual('@/lib/account-links');
    expect(describeLinkedMonth(undefined, ['QA Debit'])).toBeNull();
    expect(describeLinkedMonth({ spent_this_month: 0, received_this_month: 0 }, ['QA Debit'])).toBeNull();
    expect(describeLinkedMonth({ spent_this_month: 500, received_this_month: 0 }, ['QA Debit 9911'])).toBe(
      'Also ₹500 paid with QA Debit 9911 this month. It is in the balance above.'
    );
    expect(describeLinkedMonth({ spent_this_month: 500, received_this_month: 1200 }, ['Debit', 'UPI'])).toBe(
      'Also ₹500 paid and ₹1,200 received with Debit and UPI this month. It is in the balance above.'
    );
  });
});

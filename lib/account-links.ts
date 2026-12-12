import AsyncStorage from '@react-native-async-storage/async-storage';

import { formatMoney } from '@/lib/money';

import { normalizeAccountType, type Account, type AccountType } from './accounts';

/*
 * Linked ways to pay.
 *
 * A bank account holds money. A debit card and a UPI account do not: they are
 * ways to spend from a bank account. Until 10 Dec each kept its own balance,
 * so a bank account and its debit card showed the same money twice and Money
 * added them together (2 Dec device pass).
 *
 * `account.linked_account_id` says which bank account a debit card or UPI
 * account pays from. A linked account has no balance; the bank account's
 * balance counts its entries (the API's `account_link.go`).
 */

/** The account types that can pay from a bank account. */
export const LINKABLE_ACCOUNT_TYPES: AccountType[] = ['debit_card', 'upi'];

export const canLinkAccountType = (type?: string | null) =>
  LINKABLE_ACCOUNT_TYPES.includes(normalizeAccountType(type));

/**
 * Whether the API knows about linking. A server with the field sends it on
 * every account, null when unset; an older one never sends the key, and would
 * drop a link silently — so nothing about linking is offered against it.
 */
export const accountLinksSupported = (accounts: Account[]) =>
  accounts.some((account) => 'linked_account_id' in account);

export const isLinkedAccount = (account: Pick<Account, 'linked_account_id'>) =>
  typeof account.linked_account_id === 'number' && account.linked_account_id > 0;

/** The bank accounts a debit card or UPI account can pay from. */
export const linkTargets = (accounts: Account[]) =>
  accounts.filter(
    (account) => normalizeAccountType(account.type) === 'bank' && !isLinkedAccount(account)
  );

/** The bank account this one pays from, or null. */
export const paysFromAccount = (account: Account, accounts: Account[]) =>
  isLinkedAccount(account)
    ? (accounts.find((candidate) => candidate.id === account.linked_account_id) ?? null)
    : null;

/** The debit card and UPI accounts that pay from this one. */
export const linkedWays = (account: Pick<Account, 'id'>, accounts: Account[]) =>
  accounts.filter((candidate) => candidate.linked_account_id === account.id);

/** "ICICI Bank ••8992": a name that still tells two accounts at one bank apart. */
export const accountShortName = (account: Pick<Account, 'name' | 'last4'>) => {
  const digits = account.last4?.trim();
  return digits && !account.name.includes(digits) ? `${account.name} ••${digits}` : account.name;
};

/** "Pays from ICICI Bank ••8992", or null for an account that stands alone. */
export const paysFromLabel = (account: Account, accounts: Account[]) => {
  const bank = paysFromAccount(account, accounts);
  return bank ? `Pays from ${accountShortName(bank)}` : null;
};

type BankIdentity = Pick<Account, 'provider_id' | 'provider'>;

const sameBank = (a: BankIdentity, b: BankIdentity) => {
  if (a.provider_id && b.provider_id) return a.provider_id === b.provider_id;
  const provider = (value?: string) => (value ?? '').trim().toLowerCase();
  return provider(a.provider) !== '' && provider(a.provider) === provider(b.provider);
};

/**
 * The bank account a debit card or UPI account most likely pays from, or null
 * when it could be several. A debit card pays from an account at its own bank,
 * so one such account is the answer. A UPI app is not a bank, so with no
 * account at "its bank" the guess is the only bank account there is.
 */
export const suggestedPaysFrom = (way: BankIdentity, accounts: Account[]): Account | null => {
  const banks = linkTargets(accounts);
  const atSameBank = banks.filter((bank) => sameBank(way, bank));
  if (atSameBank.length === 1) return atSameBank[0];
  return atSameBank.length === 0 && banks.length === 1 ? banks[0] : null;
};

export type AccountLinkSuggestion = {
  /** The debit card or UPI account that is not linked yet. */
  way: Account;
  /** The bank account it most likely pays from; null when it could be several. */
  bank: Account | null;
};

/**
 * The debit card and UPI accounts worth asking about once: "ICICI Bank ••1136
 * is a debit card. Does it pay from ICICI Bank ••8992?"
 *
 * Each comes with the bank account it most likely pays from
 * (`suggestedPaysFrom`), or with none when it has to be asked.
 */
export const accountLinkSuggestions = (accounts: Account[]): AccountLinkSuggestion[] => {
  if (!accountLinksSupported(accounts)) return [];
  const banks = linkTargets(accounts);
  if (banks.length === 0) return [];
  return accounts
    .filter((account) => canLinkAccountType(account.type) && !isLinkedAccount(account))
    .map((way) => ({ way, bank: suggestedPaysFrom(way, accounts) }));
};

const LINK_PROMPT_DISMISSED_KEY = 'finnri_account_link_prompt_dismissed';

/** Account ids the user said "Not now" to; they are not asked again. */
export const loadDismissedLinkPrompts = async (): Promise<number[]> => {
  try {
    const raw = await AsyncStorage.getItem(LINK_PROMPT_DISMISSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
  } catch {
    return [];
  }
};

export const dismissLinkPrompt = async (accountId: number) => {
  try {
    const dismissed = await loadDismissedLinkPrompts();
    if (dismissed.includes(accountId)) return;
    await AsyncStorage.setItem(LINK_PROMPT_DISMISSED_KEY, JSON.stringify([...dismissed, accountId]));
  } catch {
    // A prompt that cannot remember being dismissed is only asked again.
  }
};

/** "Also ₹500 paid with QA Debit this month. It is in the balance above." */
export function describeLinkedMonth(
  linked: { spent_this_month: number; received_this_month: number } | undefined,
  names: string[]
): string | null {
  if (!linked) return null;
  const spent = Number(linked.spent_this_month) || 0;
  const received = Number(linked.received_this_month) || 0;
  if (spent <= 0 && received <= 0) return null;
  const via = names.length > 0 ? names.join(' and ') : 'linked ways to pay';
  const parts = [
    spent > 0 ? `${formatMoney(spent)} paid` : null,
    received > 0 ? `${formatMoney(received)} received` : null,
  ].filter(Boolean);
  return `Also ${parts.join(' and ')} with ${via} this month. It is in the balance above.`;
}

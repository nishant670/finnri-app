import { MaterialCommunityIcons } from '@expo/vector-icons';

import { accountShortName, isLinkedAccount, linkedWays, paysFromLabel } from '@/lib/account-links';
import { Account, AccountType, normalizeAccountType, type AnnualFeeStatus } from '@/lib/accounts';
import { accountArtFrom, cardArtFor, type AccountArt } from '@/lib/card-art';
import { formatRelativeDay } from '@/lib/datetime';
import { formatMoney } from '@/lib/money';

export const accountTypeLabels: Record<AccountType, string> = {
  cash: 'Cash',
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  bank: 'Bank account',
  wallet: 'Wallet',
  upi: 'UPI',
  other: 'Other account',
};

export const accountVisuals: Record<
  AccountType,
  {
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
    bg: string;
  }
> = {
  cash: { icon: 'cash', color: '#64748B', bg: '#F1F5F9' },
  credit_card: { icon: 'credit-card-outline', color: '#A855F7', bg: '#F3E8FF' },
  debit_card: { icon: 'credit-card-chip-outline', color: '#14B8A6', bg: '#CCFBF1' },
  bank: { icon: 'bank-outline', color: '#2563EB', bg: '#DBEAFE' },
  wallet: { icon: 'wallet-outline', color: '#F97316', bg: '#FFEDD5' },
  upi: { icon: 'qrcode-scan', color: '#22C55E', bg: '#DCFCE7' },
  other: { icon: 'wallet-outline', color: '#64748B', bg: '#F1F5F9' },
};

const providerVisualIcons: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
  bank: 'bank',
  'credit-card': 'credit-card',
  wallet: 'wallet',
  'qrcode-scan': 'qrcode-scan',
  google: 'google',
  'alpha-p-circle': 'alpha-p-circle',
  amazon: 'shopping-outline',
};

/** Provider-specific local icon when the catalogue has one, with the account
 * type's established colour/background so a provider never introduces an
 * unthemed brand colour. */
export const getAccountVisual = (account: Account) => {
  const fallback = accountVisuals[normalizeAccountType(account.type)];
  const icon = providerVisualIcons[account.provider_details?.asset_key ?? ''];
  return icon ? { ...fallback, icon } : fallback;
};

/** A pay-later credit line (CRED flash, LazyPay): a card underneath, named as what it is. */
export const isPayLater = (account: Pick<Account, 'type' | 'credit_kind'>) =>
  normalizeAccountType(account.type) === 'credit_card' && account.credit_kind === 'pay_later';

/** "Credit card", "Wallet", or "Pay later" for a pay-later line. */
export const getAccountTypeLabel = (account: Pick<Account, 'type' | 'credit_kind'>) =>
  isPayLater(account) ? 'Pay later' : accountTypeLabels[normalizeAccountType(account.type)];

export const formatAccountIdentifier = (account: Account) => {
  const lastDigits = (account.last4 || account.identifier)?.replace(/\D/g, '').slice(-4);
  if (lastDigits) return `•••• ${lastDigits}`;
  if (account.upi_handle) return account.upi_handle;
  if (account.wallet_nickname) return account.wallet_nickname;
  if (account.provider) return account.provider;
  return getAccountTypeLabel(account);
};

/* ------------------------------------------------------------------ *
 * Figures
 *
 * Every account used to read ₹0 with a "No balance" chip while the ledger held
 * three months of spending, and the credit card read ₹2,00,000 — its limit,
 * formatted exactly like money the user had. The backend now derives the real
 * figures (`account.summary`); these helpers decide which one an account leads
 * with, so no screen has to guess.
 *
 * The rule that must not bend: `credit_limit` is only ever a denominator.
 * ------------------------------------------------------------------ */

export type AccountHeadline = {
  label: string;
  amount: number;
  /** Shown instead of the amount when there is genuinely nothing to report. */
  placeholder?: string;
};

export const hasLedgerActivity = (account: Account) => (account.summary?.entries_total ?? 0) > 0;

export const hasOpeningBalance = (account: Account) =>
  Boolean(account.balance_tracked) || (typeof account.balance === 'number' && account.balance !== 0);

/**
 * The one money figure an account row leads with: what a card owes, what a
 * wallet or bank account holds once the user gave it a balance, or else what
 * it has spent so far this month.
 */
export const getAccountHeadline = (account: Account): AccountHeadline => {
  const summary = account.summary;

  if (normalizeAccountType(account.type) === 'credit_card') {
    return { label: 'Outstanding', amount: summary?.outstanding ?? account.balance ?? 0 };
  }

  // A meal wallet that is never spent from this month still holds ₹33,184;
  // "Spent this month ₹0" told the user nothing they opened it for.
  if (typeof summary?.running_balance === 'number') {
    return { label: 'Balance', amount: summary.running_balance };
  }

  return {
    label: 'Spent this month',
    amount: summary?.spent_this_month ?? 0,
    placeholder: hasLedgerActivity(account) ? undefined : 'No spend yet',
  };
};

export type CreditUsage = {
  outstanding: number;
  limit: number;
  /** True percentage — can exceed 100. Clamp only the bar, never the number. */
  percent: number;
  /** "₹23,500 of ₹2,00,000 used" */
  label: string;
};

export const getCreditUsage = (account: Account): CreditUsage | null => {
  if (normalizeAccountType(account.type) !== 'credit_card') return null;
  const limit = account.credit_limit ?? 0;
  if (limit <= 0) return null;

  const outstanding = account.summary?.outstanding ?? account.balance ?? 0;
  const percent = account.summary?.credit_utilisation ?? Math.max(0, (outstanding / limit) * 100);
  return {
    outstanding,
    limit,
    percent,
    label: `${formatMoney(outstanding)} of ${formatMoney(limit)} used`,
  };
};

/**
 * The limit breakdown, when the card has one.
 *
 * The card detail screen leads with this instead of a bare outstanding figure:
 * available limit is what a card user actually opens the app to find out.
 * Rows in a list stay on `getAccountHeadline`, where there is only room for
 * one number and "what you owe" is the more useful one at a glance.
 */
export const getCardLimit = (account: Account) =>
  normalizeAccountType(account.type) === 'credit_card' ? (account.summary?.limit ?? null) : null;

/** The bill to pay, when a statement has been entered. */
export const getCurrentStatement = (account: Account) =>
  normalizeAccountType(account.type) === 'credit_card'
    ? (account.summary?.current_statement ?? null)
    : null;

/**
 * Whether a card is being tracked from its bill or only from the ledger.
 *
 * A card with no statement is reporting what Finnri happens to know, which is
 * only as complete as what the user has logged. Screens use this to say so
 * rather than presenting an estimate as a fact.
 */
export const isCardTrackedFromStatement = (account: Account) =>
  getCardLimit(account)?.outstanding_source === 'statement';

/**
 * Opening balance plus everything logged since. Only exists when the user
 * actually entered an opening balance — otherwise this would be net flow
 * wearing a balance's clothes.
 */
export const getRunningBalance = (account: Account): number | null =>
  typeof account.summary?.running_balance === 'number' ? account.summary.running_balance : null;

/** "Last activity Yesterday", or null for an account nothing has touched. */
export const getLastActivityLabel = (account: Account): string | null =>
  formatRelativeDay(account.summary?.last_activity_date);

export const getCreditDueLabel = (dueDay?: number) => {
  if (!dueDay || dueDay < 1 || dueDay > 31) return null;

  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dueDate = new Date(today.getFullYear(), today.getMonth(), dueDay);
  if (dueDate < startOfToday) dueDate.setMonth(dueDate.getMonth() + 1);

  const diffDays = Math.ceil((dueDate.getTime() - startOfToday.getTime()) / 86400000);
  if (diffDays === 0) return 'Due today';
  if (diffDays === 1) return 'Due tomorrow';
  if (diffDays <= 7) return `Due in ${diffDays} days`;
  return `Due on ${dueDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
};

/** The next user-visible state of a card's configurable due reminder. */
export const getCreditReminderLabel = (account: Account) => {
  if (account.reminder_enabled === false) return 'Reminders off';
  if (!account.due_day || account.due_day < 1 || account.due_day > 31) {
    return 'Add a due date to schedule reminders';
  }

  const leadDays = Math.min(30, Math.max(0, account.reminder_days_before ?? 3));
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const statementDue = account.summary?.current_statement?.due_date;
  let dueDate = statementDue ? new Date(`${statementDue}T00:00:00`) : new Date(NaN);
  if (Number.isNaN(dueDate.getTime()) || account.summary?.current_statement?.status === 'paid') {
    dueDate = new Date(today.getFullYear(), today.getMonth(), account.due_day);
    if (dueDate < startOfToday) dueDate.setMonth(dueDate.getMonth() + 1);
  }

  const reminderDate = new Date(dueDate);
  reminderDate.setDate(reminderDate.getDate() - leadDays);
  const daysUntil = Math.ceil((reminderDate.getTime() - startOfToday.getTime()) / 86400000);
  if (daysUntil === 0) return 'Reminder today';
  if (daysUntil === 1) return 'Reminder tomorrow';
  if (daysUntil > 1) {
    return `Reminder ${reminderDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
  }
  return dueDate >= startOfToday
    ? 'Reminder active for this bill'
    : 'Reminder active · bill overdue';
};

/* ------------------------------------------------------------------ *
 * Setup
 *
 * The details that make an account easy to tell apart and to track, as one
 * list both the account page and the "account added" screen draw (boards
 * R5-AcctCard, R5-AcctBank, R5-AcctAdded). A done item says what was entered;
 * a missing one says what adding it gets you.
 * ------------------------------------------------------------------ */

export type AccountSetupKey = 'provider' | 'identifier' | 'limit' | 'due' | 'balance' | 'product';

export type AccountSetupItem = {
  key: AccountSetupKey;
  label: string;
  complete: boolean;
  /** The value when done; what it is for when missing. */
  detail: string;
};

const ordinal = (day: number) => {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  return `${day}${['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`;
};

export const getAccountSetupItems = (account: Account): AccountSetupItem[] => {
  const accountType = normalizeAccountType(account.type);
  const provider = account.provider?.trim() ?? '';
  const lastDigits = account.last4?.trim();
  const identifier =
    (lastDigits ? `•••• ${lastDigits}` : '') ||
    account.upi_handle?.trim() ||
    account.wallet_nickname?.trim() ||
    account.identifier?.trim() ||
    '';
  const hasBalance = hasOpeningBalance(account);
  const running = account.summary?.running_balance;
  // Asks for what the account holds today — the figure people know, and the
  // one a wallet's top-up message prints — not what it held before the first
  // logged transaction.
  const balanceItem = (label: string): AccountSetupItem => ({
    key: 'balance',
    label,
    complete: hasBalance,
    detail: hasBalance
      ? formatMoney(typeof running === 'number' ? running : (account.balance ?? 0))
      : 'What it holds today, kept up to date as you log',
  });

  if (isPayLater(account)) {
    const limit = account.credit_limit ?? 0;
    const dueDay = account.due_day ?? 0;
    const hasDueDay = dueDay >= 1 && dueDay <= 31;
    return [
      {
        key: 'provider',
        label: 'Lender',
        complete: Boolean(provider),
        detail: provider || 'CRED flash, LazyPay, Simpl…',
      },
      {
        key: 'limit',
        label: 'Limit',
        complete: limit > 0,
        detail: limit > 0 ? formatMoney(limit) : 'See how much is left to use',
      },
      {
        key: 'due',
        label: 'Repay by',
        complete: hasDueDay,
        detail: hasDueDay ? `The ${ordinal(dueDay)} of each month` : 'Get a reminder before each bill',
      },
    ];
  }

  if (accountType === 'credit_card') {
    const limit = account.credit_limit ?? 0;
    const dueDay = account.due_day ?? 0;
    const hasDueDay = dueDay >= 1 && dueDay <= 31;
    return [
      {
        key: 'provider',
        label: 'Card issuer',
        complete: Boolean(provider),
        detail: provider || 'The bank behind the card',
      },
      {
        key: 'identifier',
        label: 'Last 4 digits',
        complete: Boolean(identifier),
        detail: identifier || 'Tell it apart from your other cards',
      },
      {
        key: 'limit',
        label: 'Credit limit',
        complete: limit > 0,
        detail: limit > 0 ? formatMoney(limit) : 'See how much of your limit is free',
      },
      {
        key: 'due',
        label: 'Due date',
        complete: hasDueDay,
        detail: hasDueDay ? `The ${ordinal(dueDay)} of each month` : 'Get a reminder before each bill',
      },
    ];
  }

  if (accountType === 'cash') return [balanceItem('Cash in hand')];

  const providerLabel =
    accountType === 'upi' ? 'UPI app' : accountType === 'wallet' ? 'Wallet' : accountType === 'other' ? 'Provider' : 'Bank';
  const identifierLabel =
    accountType === 'upi'
      ? 'UPI handle or nickname'
      : accountType === 'wallet'
        ? 'Wallet nickname'
        : 'Last 4 digits';

  return [
    {
      key: 'provider',
      label: providerLabel,
      complete: Boolean(provider),
      // A debit card's bank is the one that issued it; where its money is
      // held is the linked bank account, so don't ask that again.
      detail:
        provider ||
        (accountType === 'upi'
          ? 'GPay, PhonePe, Paytm'
          : accountType === 'debit_card'
            ? 'The bank that issued it'
            : 'Where the money is held'),
    },
    {
      key: 'identifier',
      label: identifierLabel,
      complete: Boolean(identifier),
      detail: identifier || 'Tell it apart from your other accounts',
    },
    // A debit card or UPI account that pays from a bank account has no
    // balance to ask for: the bank account holds the money.
    ...(isLinkedAccount(account) ? [] : [balanceItem('Current balance')]),
  ];
};

/** How a missing detail can be filled in where it is listed (P62). */
export type SetupInlineField = {
  keyboard: 'number' | 'text';
  placeholder: string;
  /** "₹" on money fields. */
  prefix?: string;
  /** What is wrong with the value, or null when it can be saved. */
  validate: (value: string) => string | null;
};

const digitsOnly = (value: string) => value.replace(/[^0-9]/g, '');
const money = (value: string) => Number(value.replace(/[^0-9.]/g, ''));

/**
 * The field a setup row opens into (P62, boards R5-AcctCard-Proposals and
 * R5-AcctAdded-Proposals), or null when the detail needs the full form — a
 * bank or card issuer is picked from a list there.
 */
export const setupInlineField = (account: Account, item: AccountSetupItem): SetupInlineField | null => {
  const type = normalizeAccountType(account.type);
  switch (item.key) {
    case 'identifier':
      if (type === 'upi' || type === 'wallet') {
        return {
          keyboard: 'text',
          placeholder: type === 'upi' ? 'name@bank or a nickname' : 'A nickname',
          validate: (value) => (value.trim() ? null : 'Enter something to tell it apart'),
        };
      }
      return {
        keyboard: 'number',
        placeholder: '1234',
        validate: (value) => (digitsOnly(value).length === 4 ? null : 'Enter the last 4 digits'),
      };
    case 'limit':
      return {
        keyboard: 'number',
        prefix: '₹',
        placeholder: isPayLater(account) ? 'Your limit' : 'Your card’s limit',
        validate: (value) => (money(value) > 0 ? null : 'Enter a limit above zero'),
      };
    case 'due':
      return {
        keyboard: 'number',
        placeholder: 'Day of the month, 1–31',
        validate: (value) => {
          const day = Number(digitsOnly(value));
          return day >= 1 && day <= 31 ? null : 'Enter a day from 1 to 31';
        },
      };
    case 'balance':
      return {
        keyboard: 'number',
        prefix: '₹',
        placeholder: 'What it holds today',
        validate: (value) => (value.trim() && Number.isFinite(money(value)) ? null : 'Enter an amount'),
      };
    default:
      return null;
  }
};

/**
 * The account with one detail set, ready for `updateAccount` — for every
 * detail but the balance, which goes through `setAccountBalance` so the
 * server works back to the opening.
 */
export const withSetupDetail = (account: Account, key: string, raw: string): Account => {
  const type = normalizeAccountType(account.type);
  switch (key) {
    case 'identifier':
      if (type === 'upi') return { ...account, upi_handle: raw.trim() };
      if (type === 'wallet') return { ...account, wallet_nickname: raw.trim() };
      return { ...account, last4: digitsOnly(raw).slice(-4) };
    case 'limit':
      return { ...account, credit_limit: money(raw) };
    case 'due':
      return { ...account, due_day: Number(digitsOnly(raw)) };
    default:
      return account;
  }
};

/** "Which card is this?" as one more thing to set up: which of the bank's cards it is. */
export const cardProductSetupItem: AccountSetupItem = {
  key: 'product',
  label: 'Which card is this?',
  complete: false,
  detail: 'Picks its real look and what it earns',
};

/** The reminder as a Details row's value: "28 Dec", "Today", "Off". */
export const reminderRowValue = (label: string) => {
  if (label === 'Reminders off') return 'Off';
  const value = label.replace(/^Reminder /, '');
  return value.charAt(0).toUpperCase() + value.slice(1);
};

/** "₹2,500 · renews in March". */
export const annualFeeRowValue = (status: Pick<AnnualFeeStatus, 'fee' | 'renewal_date' | 'fee_month'>) => {
  const renewal = new Date(`${status.renewal_date}T00:00:00`);
  const month = Number.isNaN(renewal.getTime())
    ? status.fee_month
    : renewal.toLocaleDateString('en-IN', { month: 'long' });
  return [formatMoney(status.fee), month ? `renews in ${month}` : null].filter(Boolean).join(' · ');
};

/** What a rule row says: "Fuel, Groceries", or that nothing is set. */
export const usedFirstForValue = (phrases: string[]) =>
  phrases.length > 0 ? phrases.join(', ') : 'Nothing yet';

/* ------------------------------------------------------------------ *
 * Drawn objects (Money tab audit, section 2)
 * ------------------------------------------------------------------ */

/** What an account is drawn as, with the look the user picked. */
export const artForAccount = (account: Account): AccountArt => accountArtFrom(account, cardArtFor(account));

/** "Debit ••1136", "UPI": a linked way to pay, as its bank's foot line names it. */
const wayLabel = (way: Account) => {
  const type = normalizeAccountType(way.type);
  const digits = way.last4?.trim();
  if (type === 'debit_card') return digits ? `Debit ••${digits}` : 'Debit card';
  if (type === 'upi') return 'UPI';
  return accountShortName(way);
};

export type AccountSketchLines = {
  name: string;
  kind: string;
  idLine: string;
  foot: string;
  figure: { amount: string; sub: string } | null;
};

/**
 * The words on an account's drawn object: its name and kind, its digits or
 * handle, and a foot line saying how it connects — a linked card "Pays from
 * ICICI ••8992", a bank account the ways that pay from it. `withFigure` adds
 * the figure the account leads with.
 */
export const accountSketchLines = (
  account: Account,
  accounts: Account[],
  { withFigure = true }: { withFigure?: boolean } = {}
): AccountSketchLines => {
  const ways = linkedWays(account, accounts);
  const foot =
    paysFromLabel(account, accounts) ??
    (ways.length > 0
      ? // Two ways fit on the object's foot line; more become "+N".
        [...ways.slice(0, 2).map(wayLabel), ...(ways.length > 2 ? [`+${ways.length - 2}`] : [])].join(' · ')
      : (account.provider_details?.display_name || account.provider || '').trim());
  const identifier = formatAccountIdentifier(account);
  const headline = getAccountHeadline(account);
  return {
    name: account.name,
    kind: getAccountTypeLabel(account),
    idLine: identifier === getAccountTypeLabel(account) || identifier === foot ? '' : identifier.replace('••••', '••'),
    foot: foot === account.name ? '' : foot,
    figure: withFigure
      ? { amount: headline.placeholder ?? formatMoney(headline.amount), sub: headline.label }
      : null,
  };
};

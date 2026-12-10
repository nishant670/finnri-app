import type { MaterialCommunityIcons } from '@expo/vector-icons';
import { getAccountSetupItems } from '@/lib/account-display';
import type { Account, AccountType, CreditKind } from '@/lib/accounts';

export type AccountTypeOption = {
  key: AccountType;
  /** Set on the Pay later tile: a credit_card account of that kind. */
  creditKind?: CreditKind;
  label: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  bgColor: string;
};

export type ProviderOption = {
  id: string;
  name: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** 'pay_later' for a pay-later lender such as CRED flash. */
  creditKind?: CreditKind;
};

export const typeOptions: AccountTypeOption[] = [
  { key: 'cash', label: 'Cash', icon: 'cash', color: '#2ECC71', bgColor: '#EAF8F0' },
  {
    key: 'credit_card',
    label: 'Credit',
    icon: 'credit-card',
    color: '#8257E5',
    bgColor: '#F4F1FE',
  },
  {
    // CRED flash, LazyPay, Simpl: a limit, a monthly statement and a short
    // window to repay. The card machinery, under its own name.
    key: 'credit_card',
    creditKind: 'pay_later',
    label: 'Pay later',
    icon: 'timer-sand',
    color: '#8257E5',
    bgColor: '#F4F1FE',
  },
  {
    key: 'debit_card',
    label: 'Debit',
    icon: 'credit-card-chip-outline',
    color: '#00A8FF',
    bgColor: '#E6F6FF',
  },
  { key: 'wallet', label: 'Wallet', icon: 'wallet', color: '#FF9F43', bgColor: '#FFF4EB' },
  { key: 'upi', label: 'UPI', icon: 'qrcode-scan', color: '#00D2B4', bgColor: '#E6FBFA' },
  { key: 'bank', label: 'Bank', icon: 'bank', color: '#3B5998', bgColor: '#EBF0FF' },
  { key: 'other', label: 'Other', icon: 'dots-horizontal', color: '#546E7A', bgColor: '#F0F4F7' },
];

/** Spoken names for the swatches — a screen reader cannot say "#54A0FF". */
export const COLOR_NAMES: Record<string, string> = {
  '#FF7A7A': 'Coral',
  '#FF9F43': 'Orange',
  '#FFD32D': 'Yellow',
  '#2ECC71': 'Green',
  '#54A0FF': 'Blue',
  '#8190FF': 'Periwinkle',
  '#B57AFF': 'Lavender',
  '#FF79B0': 'Pink',
  '#00D2B4': 'Teal',
  '#8257E5': 'Purple',
  '#00A8FF': 'Sky blue',
  '#546E7A': 'Slate',
};

export const COLORS = [
  '#FF7A7A',
  '#FF9F43',
  '#FFD32D',
  '#2ECC71',
  '#54A0FF',
  '#8190FF',
  '#B57AFF',
  '#FF79B0',
];

export const providerIcon = (assetKey: string): keyof typeof MaterialCommunityIcons.glyphMap => {
  const supported: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
    bank: 'bank',
    'credit-card': 'credit-card',
    wallet: 'wallet',
    'qrcode-scan': 'qrcode-scan',
    google: 'google',
    'alpha-p-circle': 'alpha-p-circle',
    amazon: 'shopping-outline',
  };
  return supported[assetKey] ?? 'bank-outline';
};

export const DAYS = Array.from({ length: 31 }, (_, i) => (i + 1).toString());
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const DEFAULT_ACCOUNT_NAMES: Record<AccountType, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank Account',
  credit_card: 'Credit Card',
  debit_card: 'Debit Card',
  wallet: 'Wallet',
  other: 'Other Account',
};

export const DEFAULT_ACCOUNT_COLORS: Record<AccountType, string> = {
  cash: '#2ECC71',
  upi: '#00D2B4',
  bank: '#54A0FF',
  credit_card: '#8257E5',
  debit_card: '#00A8FF',
  wallet: '#FF9F43',
  other: '#546E7A',
};

export const ACCOUNT_DETAIL_COPY: Record<
  AccountType,
  {
    message: string;
    providerLabel?: string;
    /** The label on the one-sheet form: "Which card?". */
    providerQuestion?: string;
    providerPlaceholder?: string;
    balanceLabel: string;
    balanceHint: string;
    identifierLabel?: string;
    identifierPlaceholder?: string;
    identifierIcon?: keyof typeof MaterialCommunityIcons.glyphMap;
  }
> = {
  cash: {
    message: 'How much cash do you have on you right now?',
    balanceLabel: 'Cash in hand',
    balanceHint: 'What you have on you today. Finnri keeps it up to date as you log.',
  },
  upi: {
    message: 'Which UPI app is this? It keeps your scan-and-pay spends together.',
    providerLabel: 'UPI app',
    providerQuestion: 'Which UPI app?',
    providerPlaceholder: 'Search or type a UPI app',
    balanceLabel: 'Current balance',
    balanceHint: 'What it holds today. Finnri keeps it up to date as you log.',
    identifierLabel: 'UPI ID or nickname',
    identifierPlaceholder: 'name@bank or personal UPI',
    identifierIcon: 'at',
  },
  bank: {
    message: 'Add the bank and last 4 digits so you can tell your accounts apart.',
    providerLabel: 'Bank',
    providerQuestion: 'Which bank?',
    providerPlaceholder: 'Search or type a bank',
    balanceLabel: 'Balance today',
    balanceHint: 'Optional. What it holds today. Finnri keeps it up to date as you log.',
    identifierLabel: 'Last 4 digits',
    identifierPlaceholder: '1234',
    identifierIcon: 'numeric-4-box-outline',
  },
  credit_card: {
    message: 'Add the limit and due date, and Finnri reminds you before the bill is due.',
    providerLabel: 'Card issuer',
    providerQuestion: 'Which card?',
    providerPlaceholder: 'Search or type a bank (HDFC, Amex…)',
    balanceLabel: 'Opening outstanding',
    balanceHint: 'What you already owed before your first logged transaction.',
    identifierLabel: 'Last 4 digits',
    identifierPlaceholder: '••••',
    identifierIcon: 'numeric-4-box-outline',
  },
  debit_card: {
    message: 'Add the bank and last 4 digits so you can tell your cards apart.',
    providerLabel: 'Bank',
    providerQuestion: 'Which bank?',
    providerPlaceholder: 'Search or type a bank',
    balanceLabel: 'Current balance',
    balanceHint: 'What it holds today. Finnri keeps it up to date as you log.',
    identifierLabel: 'Last 4 digits',
    identifierPlaceholder: '1234',
    identifierIcon: 'numeric-4-box-outline',
  },
  wallet: {
    message: 'Which wallet is this? A balance keeps prepaid spends separate.',
    providerLabel: 'Wallet',
    providerQuestion: 'Which wallet?',
    providerPlaceholder: 'Search or type a wallet',
    balanceLabel: 'Balance today',
    balanceHint: 'Optional. What it holds today. Finnri keeps it up to date as you log.',
    identifierLabel: 'Nickname',
    identifierPlaceholder: 'Personal wallet',
    identifierIcon: 'wallet-outline',
  },
  other: {
    message: 'Add a balance or a short note to tell this one apart.',
    balanceLabel: 'Current balance',
    balanceHint: 'What it holds today. Finnri keeps it up to date as you log.',
    identifierLabel: 'Nickname or reference',
    identifierPlaceholder: 'Reference or nickname',
    identifierIcon: 'card-text-outline',
  },
};

/**
 * A pay-later line's step two: the card fields under the names a pay-later
 * app uses, and no last 4 digits — there is no card to read them off.
 */
export const PAY_LATER_DETAIL_COPY: (typeof ACCOUNT_DETAIL_COPY)['credit_card'] = {
  message: 'Add the limit and the day you repay, and Finnri reminds you before it is due.',
  providerLabel: 'Lender',
  providerQuestion: 'Which lender?',
  providerPlaceholder: 'Search or type (CRED flash, LazyPay…)',
  balanceLabel: 'Opening outstanding',
  balanceHint: 'What you already owed before your first logged transaction.',
};

/**
 * The name the one-sheet form fills in until the user types their own:
 * "SBI Card ••4321". Digits only where they are a card or account number; a
 * UPI handle or wallet nickname is not something to print in every list.
 */
export const suggestAccountName = ({
  type,
  creditKind,
  provider,
  identifier,
}: {
  type: AccountType;
  creditKind: CreditKind;
  provider: string;
  identifier: string;
}) => {
  const base =
    provider.trim() || (creditKind === 'pay_later' ? 'Pay later' : DEFAULT_ACCOUNT_NAMES[type]);
  const hasCardDigits =
    (type === 'bank' || type === 'credit_card' || type === 'debit_card') &&
    creditKind !== 'pay_later' &&
    /^\d{4}$/.test(identifier);
  return hasCardDigits ? `${base} ••${identifier}` : base;
};

/** What the form's More details fold holds, for its closed row. */
export const moreDetailsSummary = (type: AccountType, creditKind: CreditKind, linked = false) => {
  // Anything that holds money asks its balance up front, outside the fold. A
  // debit card or UPI account that pays from a bank account has none to ask.
  if (type === 'cash' || type === 'bank' || type === 'wallet' || linked) return 'Colour, default';
  if (type !== 'credit_card') return 'Balance, colour, default';
  return creditKind === 'pay_later'
    ? 'Limit, repay date, colour, default'
    : 'Limit, due date, colour, default';
};

/** How many of the account's setup details are still missing (see `getAccountSetupItems`). */
export const getMissingSetupCount = (account: Account) =>
  getAccountSetupItems(account).filter((item) => !item.complete).length;

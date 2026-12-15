import type { ParseDraft } from '@/lib/parse';
import type { PaymentMode } from '@/lib/payment-modes';

/**
 * B7 route C: reads bank, card and UPI alert texts on the phone, by rules.
 *
 * No AI and no network: the text never leaves the phone here. What a person
 * keeps is saved as an ordinary entry with only its fields; the text itself is
 * never sent (see `docs/sms-inbox/PLAN_2026-12-10.md` §5, decisions R1–R9).
 *
 * Built for the common Indian formats (HDFC, ICICI, SBI, Axis, Kotak and the
 * like). Anything it can't read cleanly comes back `unreadable`, never guessed:
 * a wrong amount saved from a bank text is worse than one left for the person.
 */

export type SmsSkipReason =
  | 'otp'
  | 'promo'
  | 'card_due'
  | 'card_bill'
  | 'failed'
  | 'atm'
  | 'upcoming'
  | 'refund_due'
  | 'not_payment';

export type SmsTransaction = {
  kind: 'transaction';
  text: string;
  hash: string;
  amount: number;
  direction: 'debit' | 'credit';
  /** YYYY-MM-DD, or null when the text gives no date. */
  date: string | null;
  /** HH:MM, or null. */
  time: string | null;
  last4: string | null;
  bank: string | null;
  mode: PaymentMode;
  merchant: string | null;
  category: string | null;
  refund: boolean;
};

export type SmsReading =
  | SmsTransaction
  | { kind: 'skipped'; text: string; hash: string; reason: SmsSkipReason }
  | { kind: 'unreadable'; text: string; hash: string };

/* ---- Identity ------------------------------------------------------------- */

const fnv1a = (text: string, seed: number) => {
  let hash = seed;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const comparable = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * One id per text, whatever spacing it was pasted with, so the same alert
 * pasted twice (or shared after it was pasted) is recognised.
 */
export const smsHash = (text: string) => {
  const normal = comparable(text);
  return `sms-${fnv1a(normal, 0x811c9dc5)}${fnv1a(normal, 0x01234567)}`;
};

/* ---- Splitting a paste ---------------------------------------------------- */

/** "Rs.", "Rs:", "Rs", "INR", "INR:" and "₹", each with or without a space. */
const CURRENCY = String.raw`(?:₹|\brs[.:]?|\binr[.:]?)`;
const AMOUNT_RE = new RegExp(`${CURRENCY}\\s*[0-9][0-9,]*(?:\\.\\d{1,2})?`, 'i');
const DEBIT_RE =
  /\b(debited|spent|paid|sent|withdrawn|withdrawal|purchase|deducted|charged|txn of|transaction of|thank you for using)\b/i;
const CREDIT_RE = /\b(credited|received|deposited|refunded|refund|reversed|reversal)\b/i;

/** A line that reads as a whole alert on its own. */
const looksLikeAlert = (line: string) =>
  AMOUNT_RE.test(line) && (DEBIT_RE.test(line) || CREDIT_RE.test(line));

/**
 * The texts in a paste. Texts are separated by a blank line; a block whose
 * lines are each a whole alert (several shared at once) is split by line.
 * The same text twice in one paste counts once.
 */
export const splitPastedTexts = (input: string): string[] => {
  const blocks = input
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const texts = blocks.flatMap((block) => {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.length > 1 &&
      lines.filter(looksLikeAlert).length > 1 &&
      lines.every(looksLikeAlert)
      ? lines
      : [lines.join(' ')];
  });
  const seen = new Set<string>();
  return texts.filter((text) => {
    const key = comparable(text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/* ---- Pieces --------------------------------------------------------------- */

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const MONTH_NAME =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;

const pad = (value: number) => String(value).padStart(2, '0');

const isoDate = (year: number, month: number, day: number) => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
};

const fullYear = (raw: string) => {
  const value = Number(raw);
  return raw.length <= 2 ? 2000 + value : value;
};

/** The date the alert gives, if it is a real one and not in the future. */
export const readSmsDate = (text: string, now = new Date()): string | null => {
  const candidates: (string | null)[] = [];
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) candidates.push(isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3])));
  // Indian order: day first.
  const numeric = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (numeric)
    candidates.push(isoDate(fullYear(numeric[3]), Number(numeric[2]), Number(numeric[1])));
  const named = text.match(/\b(\d{1,2})[\s-]?([a-z]{3,4})[a-z]*[\s,-]?(\d{4}|\d{2})?\b/gi) ?? [];
  for (const piece of named) {
    const parts = piece.match(/(\d{1,2})[\s-]?([a-z]{3,4})[a-z]*[\s,-]?(\d{4}|\d{2})?/i);
    const month = parts ? MONTHS[parts[2].toLowerCase()] : undefined;
    if (!parts || !month) continue;
    let year = parts[3] ? fullYear(parts[3]) : now.getFullYear();
    let date = isoDate(year, month, Number(parts[1]));
    // "on 28 Dec" read on 2 Jan is last year's.
    if (
      date &&
      !parts[3] &&
      date > isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate())!
    ) {
      year -= 1;
      date = isoDate(year, month, Number(parts[1]));
    }
    candidates.push(date);
    break;
  }
  // "Dec 10, 2026", "December 10 2026".
  const monthFirst = text.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i);
  if (monthFirst && MONTH_NAME.test(monthFirst[1])) {
    const month = MONTHS[monthFirst[1].slice(0, 3).toLowerCase()];
    candidates.push(isoDate(Number(monthFirst[3]), month, Number(monthFirst[2])));
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const latest = isoDate(tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate())!;
  return candidates.find((date): date is string => !!date && date <= latest) ?? null;
};

export const readSmsTime = (text: string): string | null => {
  // HDFC cards: "On 2026-12-09:13:45:12".
  const stamped = text.match(/\b20\d{2}-\d{2}-\d{2}:([01]\d|2[0-3]):([0-5]\d)/);
  if (stamped) return `${stamped[1]}:${stamped[2]}`;
  const match = text.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])/);
  return match ? `${pad(Number(match[1]))}:${match[2]}` : null;
};

/** Balances and limits are amounts too; take them out before reading the amount. */
const withoutBalances = (text: string) =>
  text.replace(
    /\b(?:avl|avail|available|aval|total|current|clear|closing|a\/c|ac)?\.?\s*(?:bal(?:ance)?|lmt|limit)\b\.?\s*(?:is|of|was|now)?\s*[:-]?\s*(?:₹|rs[.:]?|inr[.:]?)?\s*[0-9][0-9,]*(?:\.\d{1,2})?/gi,
    ' '
  );

const toAmount = (raw: string) => {
  const value = Number(raw.replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
};

/**
 * "Rs 1.5 lakh", "Rs 2 crore", "Rs 5L": the word multiplies the number. "Cr"
 * is left alone: alerts use it for "credited" ("Rs 500 Cr to A/c").
 */
const scaleAfter = (rest: string) => {
  if (/^\s*(?:lakhs?|lacs?)\b/i.test(rest) || /^L\b/.test(rest)) return 100000;
  if (/^\s*crores?\b/i.test(rest)) return 10000000;
  return 1;
};

export const readSmsAmount = (text: string): number | null => {
  const clean = withoutBalances(text);
  const money = clean.match(new RegExp(`${CURRENCY}\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)`, 'i'));
  if (money) {
    const amount = toAmount(money[1]);
    const rest = clean.slice((money.index ?? 0) + money[0].length);
    return amount === null ? null : Math.round(amount * scaleAfter(rest) * 100) / 100;
  }
  // SBI: "A/C X1234 debited by 250.0 on …".
  const bare = clean.match(
    /\b(?:debited|credited)\s+(?:by|with|for)\s+([0-9][0-9,]*(?:\.\d{1,2})?)\b/i
  );
  return bare ? toAmount(bare[1]) : null;
};

export const readSmsLast4 = (text: string): string | null => {
  const named = text.match(
    /\b(?:a\/?c|acct|account|card|ac)\.?\s*(?:no\.?|number)?\s*(?:ending(?:\s+(?:with|in))?)?\s*[:-]?\s*(?:[x*•.]+\s*)?(\d{3,6})\b/i
  );
  const masked = named ?? text.match(/(?:[x*]{2,}|\*)\s*(\d{3,6})\b/i);
  if (!masked) return null;
  const digits = masked[1];
  return digits.length > 4 ? digits.slice(-4) : digits;
};

const BANKS: [string, RegExp][] = [
  ['HDFC', /\bhdfc\b/i],
  ['ICICI', /\bicici\b/i],
  ['SBI', /\bsbi\b|state bank/i],
  ['Axis', /\baxis\b/i],
  ['Kotak', /\bkotak\b/i],
  ['Yes Bank', /\byes bank\b/i],
  ['IDFC First', /\bidfc\b/i],
  ['IndusInd', /\bindusind\b/i],
  ['PNB', /\bpnb\b|punjab national/i],
  ['Bank of Baroda', /\bbank of baroda\b|\bbob\b/i],
  ['Canara', /\bcanara\b/i],
  ['Union Bank', /\bunion bank\b/i],
  ['IDBI', /\bidbi\b/i],
  ['Federal', /\bfederal bank\b/i],
  ['RBL', /\brbl\b/i],
  ['AU', /\bau small finance\b|\bau bank\b/i],
  ['Bank of India', /\bbank of india\b/i],
  ['Indian Bank', /\bindian bank\b/i],
  ['Paytm', /\bpaytm\b/i],
  ['Airtel Payments', /\bairtel payments\b/i],
  ['OneCard', /\bonecard\b/i],
  ['Amex', /\bamex\b|american express/i],
  ['HSBC', /\bhsbc\b/i],
  ['Standard Chartered', /standard chartered/i],
  ['Citi', /\bciti(bank)?\b/i],
];

export const readSmsBank = (text: string): string | null => {
  // "to VPA swiggy@icici" names the payee's bank, not the person's.
  const own = text.replace(/[a-z0-9._-]+@[a-z][a-z0-9.]*/gi, ' ');
  let best: { name: string; at: number } | null = null;
  for (const [name, pattern] of BANKS) {
    const at = own.search(pattern);
    if (at >= 0 && (!best || at < best.at)) best = { name, at };
  }
  return best?.name ?? null;
};

export const readSmsMode = (text: string): PaymentMode => {
  if (/\bdebit card\b|\batm card\b|\bdc\b/i.test(text)) return 'Bank Account';
  if (
    /\bcredit card\b|\bcc\b|(?:avl|avail|available)\.?\s*(?:credit\s*)?(?:limit|lmt)/i.test(text)
  ) {
    return 'Credit Card';
  }
  if (/\bwallet\b|paytm balance|amazon pay balance|mobikwik/i.test(text)) return 'Wallets';
  // A 12-digit reference is a UPI one (RRN), even when the alert never says UPI.
  if (/\bupi\b|\bvpa\b|[a-z0-9._-]+@[a-z]{2,}|\bref(?:\s*no)?\b[\s:.#-]*\d{12}\b/i.test(text))
    return 'UPI';
  if (/\bcard\b/i.test(text)) return 'Credit Card';
  return 'Bank Account';
};

/** Words that end a merchant name in an alert. */
const MERCHANT_STOP =
  /\s+(?:on|towards|via|ref|refno|ref\.?no|upi|avl|avail|available|not|txn|using|from|dated|at|with|bal|call|sms|if|for|thru|through|by|is|has|was|info|in|your|a\/c|ac|acct|credited|debited|received|failed|declined|-)\b.*$|\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}.*$|\s*[.,;:()].*$|\s{2,}.*$/i;

/** A merchant never starts with these; "on your SBI Credit Card" is not one. */
const NOT_A_START = /^(?:(?:your|the|a\/?c|ac|acct|account|card|credit card|debit card)\b|\d)/i;

const MONTH_WORD = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/i;

const NOT_A_NAME =
  /^(?:neft|imps|rtgs|upi|a\/?c|ac|acct|account|your|transfer|vpa|bank|card|you|self|the|xx\d*|\*+\d*|\d+)$/i;

const tidyName = (raw: string): string | null => {
  let name = raw
    .replace(/^vpa\s+/i, '')
    // "Transferred to Mr. RAHUL": the title is not the name.
    .replace(/^(?:mr|mrs|ms|miss|dr|shri|smt|sri)\.?\s+/i, '')
    .trim();
  if (NOT_A_START.test(name)) return null;
  if (name.includes('@')) {
    name = name
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\d+/g, ' ');
  }
  name = name
    .replace(MERCHANT_STOP, '')
    .replace(/\b(?:pvt|private|ltd|limited|llp|india)\b\.?/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    name.length < 2 ||
    NOT_A_NAME.test(name) ||
    MONTH_WORD.test(name) ||
    /^[x*]+\d*$/i.test(name)
  ) {
    return null;
  }
  if (name === name.toUpperCase() || name === name.toLowerCase()) {
    name = name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  }
  return name.slice(0, 40).trim();
};

/** The first good name after any of `keywords`, each place one appears. */
const nameAfter = (text: string, keywords: RegExp): string | null => {
  for (const match of text.matchAll(keywords)) {
    const rest = text.slice((match.index ?? 0) + match[0].length);
    const candidate = rest.match(/^\s+(?:vpa\s+)?([A-Za-z0-9@&._' -]{2,60})/);
    const name = candidate ? tidyName(candidate[1]) : null;
    if (name) return name;
  }
  return null;
};

export const readSmsMerchant = (
  text: string,
  direction: 'debit' | 'credit',
  refund = false
): string | null => {
  const clean = withoutBalances(text);
  // ICICI: "Acct XX123 debited for Rs 250.00 on 10-Dec-26; SWIGGY credited."
  const icici = clean.match(/;\s*([^;.]+?)\s+credited\b/i);
  if (direction === 'debit' && icici) {
    const name = tidyName(icici[1]);
    if (name) return name;
  }
  // Axis and others: "UPI/P2M/533212345678/SWIGGY LIMITED".
  const upiPath = clean.match(
    /\bupi\/(?:[a-z0-9]+\/)*?\d{6,}\/([a-z][^/\n]*?)(?:\/|\s{2,}|\s+not\b|$)/i
  );
  if (upiPath) {
    const name = tidyName(upiPath[1]);
    if (name) return name;
  }
  if (direction === 'debit') {
    return (
      nameAfter(clean, /\b(?:at|to|towards|trf to|transfer to|paid to|info:?)(?=\s)/gi) ??
      // ICICI cards: "spent using … Card XX9012 on 07-Dec-26 on FLIPKART".
      nameAfter(clean, /\bon(?=\s)/gi)
    );
  }
  return (
    nameAfter(clean, /\b(?:from|by)(?=\s)/gi) ??
    // A reversal names the shop the spend was at: "Txn of Rs 500 at AMAZON … reversed".
    (refund ? nameAfter(clean, /\b(?:at|to|towards|info:?)(?=\s)/gi) : null)
  );
};

const CATEGORY_WORDS: [string, RegExp][] = [
  [
    'Food & Drinks',
    /swiggy|zomato|domino|mcdonald|kfc|starbucks|pizza|cafe|restaurant|eats|chai|bakery|blinkit|zepto|bigbasket|instamart|dmart|grocer/i,
  ],
  [
    'Transport',
    /\buber\b|\bola\b|rapido|metro|fuel|petrol|diesel|hpcl|bpcl|iocl|indian oil|shell|fastag|parking/i,
  ],
  [
    'Travel',
    /makemytrip|goibibo|indigo|air india|vistara|irctc|redbus|\boyo\b|airbnb|cleartrip|ixigo/i,
  ],
  ['Shopping', /amazon|flipkart|myntra|ajio|meesho|nykaa|tata cliq|decathlon|ikea/i],
  ['Entertainment', /netflix|spotify|hotstar|prime video|bookmyshow|youtube|jiocinema|sonyliv/i],
  [
    'Bills',
    /airtel|\bjio\b|vodafone|\bvi\b|bescom|electricity|broadband|recharge|\bgas\b|water bill|act fibernet|tata play/i,
  ],
  ['Health', /apollo|pharmacy|pharmeasy|medplus|\b1mg\b|hospital|clinic|diagnostic|netmeds/i],
];

/** A first guess from well-known names; the person's own habits win later. */
const guessCategory = (
  text: string,
  merchant: string | null,
  direction: 'debit' | 'credit',
  refund: boolean
) => {
  if (direction === 'credit') {
    if (refund) return 'Refund';
    if (/\bsalary\b|\bsal\b|payroll/i.test(text)) return 'Salary';
    if (/\binterest\b/i.test(text)) return 'Interest';
    if (/\bdividend\b/i.test(text)) return 'Dividend';
    return null;
  }
  const subject = `${merchant ?? ''} ${text}`;
  return CATEGORY_WORDS.find(([, pattern]) => pattern.test(subject))?.[0] ?? null;
};

/* ---- One text ------------------------------------------------------------- */

const COMPLETED_RE =
  /\b(debited|credited|spent|sent|received|withdrawn|deposited|paid|refunded|reversed|purchase)\b/i;

/**
 * A notice before a charge (an autopay mandate, a standing instruction, a
 * pre-debit alert). Banks must send one before each autopay charge; the charge
 * itself comes later in its own text, so drafting this one would log it twice.
 */
const UPCOMING_RE =
  /\b(?:will|shall|would|to) be (?:auto[\s-]?)?(?:debited|deducted|charged|credited|paid|processed|reversed|refunded)\b|\bpre-?debit\b|\bis scheduled\b|\bscheduled (?:for|on)\b|\bupcoming (?:payment|debit|charge|mandate)\b|\bdue for (?:debit|payment)\b/i;

/**
 * "received" that is not money in: a biller confirming a payment the person
 * made, a transfer "received by the beneficiary", a request "received".
 */
const NOT_MONEY_IN: [RegExp, string][] = [
  // The person paid; the biller says it received it.
  [/\b(?:we have |we've )?received (?:your )?payment\b/gi, ' paid '],
  [/\b(payment of .{0,40}?)\breceived\b(?=\s+(?:for|towards|against|on|by)\b)/gi, '$1 paid '],
  // The other side received it; the person's side is the debit.
  [/\breceived by (?:the )?(?:beneficiary|payee|recipient|receiver)\b/gi, '. '],
  // A request, not money.
  [/\b(request\b.{0,40}?)\b(?:has been |is |was )?received\b/gi, '$1'],
];

/**
 * An offer, even when it says "credited": "Rs 5,00,000 can be credited in 10
 * mins", "get up to Rs 2 lakh". Pre-approved / apply-now wording without an
 * account number is an offer too; a real credit names the account.
 */
const OFFER_RE =
  /\b(?:can|could|may|might) be (?:credited|disbursed)\b|\bget (?:up ?to|upto)\b|\bup ?to (?:₹|rs|inr)|\binstant (?:loan|cash)\b/i;
const OFFER_WORDS_RE = /\bpre-?approved\b|\bapply now\b|\bloan offer\b|\bcheck eligibility\b/i;

/**
 * Money said to come later ("will be reversed in 5 days"): not money that has
 * come. Taken out before asking whether a failed payment was given back.
 */
const LATER_RE =
  /\b(?:will|shall|would|to) be (?:auto[\s-]?)?(?:\w+ )?(?:debited|deducted|charged|credited(?: back)?|paid|processed|reversed|refunded)\b/gi;

/**
 * Money given back for an earlier spend. Such a text often says "debited"
 * or "Txn of" too ("Rs 500 debited … has been reversed"); it is still money
 * in, never a second spend. Asking for a refund is not one.
 */
const REVERSAL_RE = /\b(?:reversed|reversal|refunded|refund|credited back)\b/i;
const NOT_A_REVERSAL_RE =
  /\b(?:for|to (?:request|raise|claim|get))\s+(?:a\s+)?(?:refund|reversal)\b|\b(?:refund|reversal)\s+(?:request|policy)\b/gi;

/** Someone else paid the person: "RAHUL has paid you", "Rs 500 sent to you by RAHUL". */
const PAID_YOU: [RegExp, string][] = [
  [
    /\b((?:[a-z][a-z.&']*\s+){0,2}[a-z][a-z.&']*)\s+(?:has|have)\s+(?:paid|sent|transferred)\s+(?:money\s+)?(?:to\s+)?you\b/gi,
    ' received from $1. ',
  ],
  [/\b(?:paid|sent|transferred)\s+(?:to\s+)?you\b/gi, ' credited to you '],
];

const firstIndex = (text: string, pattern: RegExp) => {
  const at = text.search(pattern);
  return at < 0 ? Number.POSITIVE_INFINITY : at;
};

export const readSms = (text: string, now = new Date()): SmsReading => {
  const body = text.replace(/\s+/g, ' ').trim();
  const hash = smsHash(text);
  const skip = (reason: SmsSkipReason): SmsReading => ({ kind: 'skipped', text, hash, reason });
  const completed = COMPLETED_RE.test(body);

  if (
    /\b(otp|one[\s-]?time[\s-]?pass(?:word|code)?|verification code)\b/i.test(body) &&
    !completed
  ) {
    return skip('otp');
  }
  const creditFirst = firstIndex(body, CREDIT_RE) < firstIndex(body, DEBIT_RE);
  // A failed payment is skipped, even when it promises the money back later:
  // that comes in its own text. Only money already back makes it a credit.
  if (
    /\b(failed|declined|unsuccessful|could not be processed|not processed)\b/i.test(body) &&
    !CREDIT_RE.test(body.replace(LATER_RE, ' '))
  ) {
    return skip('failed');
  }
  if (
    /\b(min(?:imum)?\.?\s*(?:amt|amount)?\s*due|total\s*(?:amt|amount)?\s*due|payment due|due date|due on|statement (?:is )?generated|bill (?:is )?generated)\b/i.test(
      body
    ) &&
    !/\b(debited|spent|sent|withdrawn)\b/i.test(body)
  ) {
    return skip('card_due');
  }
  if (
    /payment of .{0,40}(?:received|credited).{0,40}card|received .{0,20}payment .{0,40}card|thank you for (?:your )?payment|credit card (?:bill|payment)|\bcc (?:bill|payment)|card bill payment/i.test(
      body
    )
  ) {
    return skip('card_bill');
  }
  if (/\batm\b|cash withdrawal|withdrawn at/i.test(body) && !creditFirst) return skip('atm');
  if (UPCOMING_RE.test(body)) return skip(REVERSAL_RE.test(body) ? 'refund_due' : 'upcoming');

  const reading = [...NOT_MONEY_IN, ...PAID_YOU].reduce(
    (current, [pattern, replacement]) => current.replace(pattern, replacement),
    body
  );
  if (OFFER_RE.test(reading) || (OFFER_WORDS_RE.test(reading) && !readSmsLast4(reading))) {
    return skip('promo');
  }

  const amount = readSmsAmount(reading);
  const hasDebit = DEBIT_RE.test(reading);
  const hasCredit = CREDIT_RE.test(reading);
  const bankish = /\b(a\/?c|acct|account|card|upi|bank|ref|vpa|neft|imps)\b/i.test(reading);

  if (!amount || (!hasDebit && !hasCredit)) {
    if (
      /\b(offer|pre-?approved|eligible|apply now|loan|cashback of up to|voucher|click|limited period|upgrade|win)\b/i.test(
        reading
      )
    ) {
      return skip('promo');
    }
    return amount && bankish ? { kind: 'unreadable', text, hash } : skip('not_payment');
  }

  const readCreditFirst = firstIndex(reading, CREDIT_RE) < firstIndex(reading, DEBIT_RE);
  const reversal = REVERSAL_RE.test(reading.replace(NOT_A_REVERSAL_RE, ' '));
  const direction: 'debit' | 'credit' =
    reversal || !hasDebit ? 'credit' : hasCredit && readCreditFirst ? 'credit' : 'debit';
  const refund = direction === 'credit' && (reversal || /\bcashback\b/i.test(reading));
  const merchant = readSmsMerchant(reading, direction, refund);
  return {
    kind: 'transaction',
    text,
    hash,
    amount,
    direction,
    date: readSmsDate(body, now),
    time: readSmsTime(body),
    last4: readSmsLast4(body),
    bank: readSmsBank(body),
    mode: readSmsMode(body),
    merchant,
    category: guessCategory(body, merchant, direction, refund),
    refund,
  };
};

export const readPastedTexts = (input: string, now = new Date()): SmsReading[] =>
  splitPastedTexts(input).map((text) => readSms(text, now));

/* ---- Into the shared draft ------------------------------------------------ */

/** Said on every entry kept from a text; the text itself is never the note. */
export const SMS_ENTRY_NOTE = 'From a bank text';

const accountHint = (reading: SmsTransaction) =>
  [reading.bank, reading.last4 ? `XX${reading.last4}` : null].filter(Boolean).join(' ') || null;

/**
 * The draft the shared form fills from (`applyParsedDraftToForm`), so an
 * inbox row reads like any other capture. `source_text` stays empty: the alert
 * is never sent with the entry.
 */
export const smsDraft = (reading: SmsTransaction): ParseDraft => {
  const title =
    reading.merchant ??
    (reading.direction === 'credit' ? (reading.refund ? 'Refund' : 'Money received') : 'Payment');
  return {
    type: reading.direction === 'credit' ? 'income' : 'expense',
    title: reading.refund && reading.merchant ? `Refund from ${reading.merchant}` : title,
    time: reading.time,
    amount: reading.amount,
    currency: 'INR',
    mode: reading.mode,
    mode_source: 'read',
    card_network: null,
    account_hint: accountHint(reading),
    category: reading.category,
    merchant: reading.merchant,
    tag: null,
    note: SMS_ENTRY_NOTE,
    date: reading.date,
    source_text: null,
    missing_fields: reading.date ? [] : ['date'],
  };
};

export const SKIP_LABELS: Record<SmsSkipReason, string> = {
  otp: 'a one-time code',
  promo: 'an offer',
  card_due: 'a card bill reminder',
  card_bill: 'a card bill payment',
  failed: 'a failed payment',
  atm: 'a cash withdrawal',
  upcoming: 'a charge still to come',
  refund_due: 'a refund still to come',
  not_payment: 'not a payment',
};

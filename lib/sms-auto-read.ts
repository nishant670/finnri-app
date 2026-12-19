import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

import {
  addReadings,
  dropAutoItems,
  inboxSession,
  joinInboxSession,
  saveInbox,
  showInboxSession,
  type AddSummary,
} from '@/lib/sms-inbox';
import { readSms, type SmsReading } from '@/lib/sms-parse';

/**
 * B7 route A: Finnri reads the bank, card and UPI alert texts already on the
 * phone, with the person's OK, and drafts them into the same review inbox
 * that pasted and shared texts go to (route C). Read on app open (R2), the
 * last 30 days when turned on (R3), never saved without a Keep (R5).
 *
 * Everything stays on the phone. `modules/finnri-sms` hands over only texts
 * from business sender IDs that carry a rupee amount; `isBankText` checks the
 * same again here; the rules (`readSms`) drop codes, offers and anything that
 * isn't a payment, and only readable payments (or ones the rules couldn't
 * read) are kept in the inbox. The text never goes to Finnri's server, except
 * one the person sends to the paid "Read with AI" themself.
 *
 * Plan: docs/sms-inbox/PLAN_2026-12-10.md. Play: docs/sms-inbox/PLAY_DECLARATION_ROUTE_A.md.
 */

export type PhoneText = { sender: string; body: string; at: number };

type SmsModule = {
  canRead: () => boolean;
  readBankTexts: (sinceMs: number, limit: number) => Promise<PhoneText[]>;
};

const nativeModule =
  Platform.OS === 'android' ? requireOptionalNativeModule<SmsModule>('FinnriSms') : null;

/** How far back the first read goes (R3). */
export const BACKFILL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Texts asked for in one read; the inbox holds 200 at most. */
const READ_LIMIT = 500;
/** Coming back to the app sooner than this doesn't read again. */
export const REREAD_AFTER_MS = 30 * 1000;

/** Android with this build's reader: the only place route A exists. */
export const smsAutoReadAvailable = (source: SmsModule | null = nativeModule) => !!source;

/* ---- The sender rule, the same as the native one --------------------------- */

const HEADER = /^(?:[A-Z]{2}-)?([A-Z0-9]{3,11})(?:-([A-Z]))?$/i;
const FINANCIAL_SENDER =
  /BANK|BNK|HDFC|ICICI|SBI|AXIS|KOTAK|KMB|YESB|IDFC|INDUS|PNB|BOB|BARODA|CANARA|CANBNK|UNION|UBOI|IDBI|FEDBK|FEDBNK|FEDERL|RBL|AUBANK|AUSFB|BOI|INDBNK|IOB|CBOI|CENTBK|UCO|PSB|SIB|KVB|CUB|EQUITAS|UJJIVN|DBS|HSBC|SCB|STANCB|CITI|AMEX|ONECRD|ONECARD|SLICE|PAYTM|PYTM|PHONPE|PHONEPE|GPAY|BHIM|NPCI|UPI|AIRBNK|JIOPAY|MOBIKW|AMZPAY|CRED|CARD/i;
const AMOUNT = /(?:₹|\brs[.:]?|\binr[.:]?)\s*[0-9]|\b(?:debited|credited)\s+(?:by|with|for)\s+[0-9]/i;
const MONEY_MOVED =
  /\b(?:debited|credited|spent|sent|received|paid|withdrawn|deposited|refunded|reversed|purchase|txn)\b/i;
const ACCOUNT_WORDS = /\b(?:a\/?c|acct|account|card|upi|vpa|ref|neft|imps|rtgs|bank)\b/i;

/**
 * Whether a text may be a bank, card or UPI alert. Mirrors `isBankText` in
 * `FinnriSmsModule.kt`; keep the two in step. A person's number never passes,
 * nor a promotional (`-P`) sender, nor a text without a rupee amount.
 */
export const isBankText = (sender: string, body: string): boolean => {
  const header = sender.trim().match(HEADER);
  if (!header) return false;
  const [, root, suffix] = header;
  if (!/[a-z]/i.test(root)) return false;
  if (suffix?.toUpperCase() === 'P') return false;
  if (!AMOUNT.test(body)) return false;
  if (FINANCIAL_SENDER.test(root)) return true;
  return MONEY_MOVED.test(body) && ACCOUNT_WORDS.test(body);
};

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * What the rules make of a text from the phone. Its arrival time is known
 * here, unlike a paste: a date-less alert gets the day it came, and "on 28
 * Dec" is read against the day it came, not today.
 */
export const readPhoneText = (text: PhoneText): SmsReading => {
  const received = new Date(text.at);
  const reading = readSms(text.body, received);
  if (reading.kind !== 'transaction') return reading;
  return {
    ...reading,
    date:
      reading.date ??
      `${received.getFullYear()}-${pad(received.getMonth() + 1)}-${pad(received.getDate())}`,
    time: reading.time ?? `${pad(received.getHours())}:${pad(received.getMinutes())}`,
  };
};

/* ---- The person's switch, per account on the phone ------------------------ */

export type AutoReadState = {
  on: boolean;
  /** Read texts received after this (ms); moves on with every read. */
  readUpTo: number;
  /** When it was last read, for "Read 2 min ago" and the reread pause. */
  lastReadAt: number;
};

const OFF: AutoReadState = { on: false, readUpTo: 0, lastReadAt: 0 };
const stateKey = (owner: string) => `finnri.smsAutoRead.v1.${owner}`;

type Listener = () => void;
const listeners = new Set<Listener>();
export const subscribeAutoRead = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const loadAutoRead = async (owner: string): Promise<AutoReadState> => {
  try {
    const raw = await AsyncStorage.getItem(stateKey(owner));
    if (!raw) return OFF;
    const stored = JSON.parse(raw) as Partial<AutoReadState>;
    return {
      on: stored.on === true,
      readUpTo: Number(stored.readUpTo) || 0,
      lastReadAt: Number(stored.lastReadAt) || 0,
    };
  } catch {
    return OFF;
  }
};

const saveAutoRead = async (owner: string, state: AutoReadState) => {
  try {
    await AsyncStorage.setItem(stateKey(owner), JSON.stringify(state));
  } catch {
    // Read again next time; nothing is lost but a cursor.
  }
  listeners.forEach((listener) => listener());
};

/* ---- Android's permission -------------------------------------------------- */

/** As `MicAccess`: `blocked` means only Android's Settings can turn it on now. */
export type SmsAccess = 'granted' | 'denied' | 'blocked';

type PermissionCalls = {
  check: () => Promise<boolean>;
  request: () => Promise<string>;
};

const androidPermission: PermissionCalls = {
  check: () => PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS),
  request: () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS),
};

/** Android's prompt, shown only after Finnri's own disclosure screen. */
export async function requestSmsAccess(calls: PermissionCalls = androidPermission) {
  if (await calls.check()) return 'granted' as const;
  const answer = await calls.request();
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return 'granted' as const;
  return answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
    ? ('blocked' as const)
    : ('denied' as const);
}

/* ---- Reading --------------------------------------------------------------- */

export type ReadResult =
  | { status: 'read'; summary: AddSummary }
  /** Not turned on, or no reader in this build. */
  | { status: 'off' }
  /** Turned on, but Android's permission was taken away since: now off. */
  | { status: 'lost_permission' }
  | { status: 'busy' }
  | { status: 'failed' };

const reading = new Set<string>();

/**
 * Reads the texts that came since the last read into the person's inbox.
 * Called on app open and when the inbox opens; `force` skips the short pause
 * between reads. The inbox is changed through its shared session, so an inbox
 * screen open at the time shows the new rows and never writes over them.
 */
export async function readNewBankTexts(
  owner: string,
  {
    now = Date.now(),
    force = false,
    source = nativeModule,
  }: { now?: number; force?: boolean; source?: SmsModule | null } = {}
): Promise<ReadResult> {
  if (!source) return { status: 'off' };
  const state = await loadAutoRead(owner);
  if (!state.on) return { status: 'off' };
  if (reading.has(owner)) return { status: 'busy' };
  if (!force && now - state.lastReadAt < REREAD_AFTER_MS && now >= state.lastReadAt) {
    return { status: 'busy' };
  }
  let allowed = false;
  try {
    allowed = source.canRead();
  } catch {
    allowed = false;
  }
  if (!allowed) {
    // Taken away in Android's settings (or reset for an unused app): that is
    // the person turning it off, so it is off here too, drafts and all.
    await turnOffAutoRead(owner);
    return { status: 'lost_permission' };
  }

  reading.add(owner);
  const session = inboxSession(owner);
  const leave = joinInboxSession(owner, session, () => undefined);
  try {
    const since = Math.max(state.readUpTo, now - BACKFILL_DAYS * DAY_MS);
    const texts = (await source.readBankTexts(since, READ_LIMIT)) ?? [];
    const bankTexts = texts.filter(
      (text) =>
        typeof text?.body === 'string' &&
        typeof text?.sender === 'string' &&
        Number.isFinite(text?.at) &&
        isBankText(text.sender, text.body)
    );
    await session.ready;
    const current = session.inbox.current;
    if (!current) return { status: 'failed' };
    // Oldest first, so of two texts for one payment the later one is marked.
    const readings = [...bankTexts].sort((a, b) => a.at - b.at).map(readPhoneText);
    const { inbox: next, summary } = addReadings(current, readings, now, { origin: 'auto' });
    if (summary.added + summary.unreadable > 0) {
      showInboxSession(session, next);
      await saveInbox({ ...next, unconfirmed: session.unconfirmed.current });
    }
    const newest = texts.reduce((latest, text) => Math.max(latest, Number(text?.at) || 0), 0);
    // Still on? It may have been turned off while this read.
    const latest = await loadAutoRead(owner);
    if (latest.on) {
      await saveAutoRead(owner, {
        on: true,
        readUpTo: Math.max(state.readUpTo, newest),
        lastReadAt: now,
      });
    }
    return { status: 'read', summary };
  } catch {
    return { status: 'failed' };
  } finally {
    leave();
    reading.delete(owner);
  }
}

/**
 * The person said yes on the disclosure screen and Android granted the
 * permission: on, and the last 30 days read straight away.
 */
export async function turnOnAutoRead(
  owner: string,
  options: { now?: number; source?: SmsModule | null } = {}
): Promise<ReadResult> {
  const now = options.now ?? Date.now();
  await saveAutoRead(owner, { on: true, readUpTo: now - BACKFILL_DAYS * DAY_MS, lastReadAt: 0 });
  return readNewBankTexts(owner, { ...options, now, force: true });
}

/**
 * Off: no more reading, and every text it read that is still waiting is
 * deleted from the phone. Pasted and shared texts stay, and so does a row
 * whose save may have gone through, until it is settled.
 */
export async function turnOffAutoRead(owner: string) {
  await saveAutoRead(owner, OFF);
  const session = inboxSession(owner);
  const leave = joinInboxSession(owner, session, () => undefined);
  try {
    await session.ready;
    const current = session.inbox.current;
    if (!current) return;
    const pending = new Set(session.unconfirmed.current.flatMap((sent) => sent.rowKeys));
    const next = dropAutoItems(current, (hash) => pending.has(hash));
    if (next.items.length === current.items.length) return;
    showInboxSession(session, next);
    await saveInbox({ ...next, unconfirmed: session.unconfirmed.current });
  } finally {
    leave();
  }
}

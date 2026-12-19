import AsyncStorage from '@react-native-async-storage/async-storage';

import type { EntryForm } from '@/components/transactions/TransactionFormModal';
import type { ParseDraft } from '@/lib/parse';
import type { SmsReading, SmsSkipReason, SmsTransaction } from '@/lib/sms-parse';
import type { UnconfirmedSave } from '@/lib/tray-save';

/**
 * The bank-text inbox (B7 route C), kept on the phone only.
 *
 * Each person has their own inbox under their own key, so a second account on
 * the phone never sees the first one's texts. The texts stay here; only what a
 * person keeps leaves the phone, as an ordinary entry without the text
 * (`docs/sms-inbox/PLAN_2026-12-10.md` §5). The one exception is a text the
 * person chooses to send to the paid "Read with AI" (`app/sms-inbox.tsx`).
 *
 * Kept and ignored texts are remembered by their hash for a while, so pasting
 * or sharing the same alert again doesn't bring it back.
 */

export type InboxItem = {
  /** `smsHash` of the text; also the save's row key. */
  hash: string;
  text: string;
  addedAt: number;
  /** What the rules read, or null when they couldn't read it. */
  reading: SmsTransaction | null;
  /** A paid AI read the person asked for, kept so it is never charged twice. */
  aiDraft?: ParseDraft | null;
  /** The form as the person last left it. */
  form?: EntryForm | null;
  /** A saved entry like this one, found before "Keep all". */
  duplicate?: string | null;
  /**
   * 'auto': read from the phone's messages with the person's OK (route A,
   * `lib/sms-auto-read.ts`). Turning that off deletes these while unreviewed.
   * Missing: pasted or shared (route C), which stay until reviewed or cleared.
   */
  origin?: 'auto';
};

export type InboxDone = { at: number; how: 'kept' | 'ignored' };

export type StoredInbox = {
  owner: string;
  items: InboxItem[];
  done: Record<string, InboxDone>;
  /** Saves sent and not seen to finish; see `lib/tray-save.ts`. */
  unconfirmed: UnconfirmedSave[];
  /**
   * Bumped by every clear. Save keys include it (`inboxBatchId`), so a text
   * kept again after a clear is a new save, not the first one replayed: the
   * server would otherwise answer with the old entry (or none, if it was
   * deleted) and the row would vanish with nothing saved.
   */
  generation?: number;
};

/** The idempotency prefix for this inbox's saves; the row's hash completes the key. */
export const inboxBatchId = (inbox: Pick<StoredInbox, 'generation'> | null) =>
  inbox?.generation ? `smsinbox-g${inbox.generation}` : 'smsinbox';

/** More waiting than this and the inbox asks for a review first. */
export const MAX_INBOX_ITEMS = 200;
/** How long a kept or ignored text is remembered. */
const REMEMBER_DONE_MS = 180 * 24 * 60 * 60 * 1000;

const storageKey = (owner: string) => `finnri.smsInbox.v1.${owner}`;

export const emptyInbox = (owner: string): StoredInbox => ({
  owner,
  items: [],
  done: {},
  unconfirmed: [],
});

/* ---- Changes, for Home's count ------------------------------------------- */

type Listener = () => void;
const listeners = new Set<Listener>();
export const subscribeSmsInbox = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const notify = () => listeners.forEach((listener) => listener());

/* ---- Disk ----------------------------------------------------------------- */

export const loadInbox = async (owner: string, now = Date.now()): Promise<StoredInbox> => {
  try {
    const raw = await AsyncStorage.getItem(storageKey(owner));
    if (!raw) return emptyInbox(owner);
    const stored = JSON.parse(raw) as StoredInbox;
    if (stored?.owner !== owner || !Array.isArray(stored.items)) return emptyInbox(owner);
    const done = Object.fromEntries(
      Object.entries(stored.done ?? {}).filter(([, value]) => now - value.at < REMEMBER_DONE_MS)
    );
    return {
      owner,
      items: stored.items,
      done,
      unconfirmed: stored.unconfirmed ?? [],
      generation: Number.isInteger(stored.generation) ? stored.generation : 0,
    };
  } catch {
    return emptyInbox(owner);
  }
};

/** False when the phone couldn't write it. */
export const saveInbox = async (inbox: StoredInbox) => {
  try {
    await AsyncStorage.setItem(storageKey(inbox.owner), JSON.stringify(inbox));
    notify();
    return true;
  } catch {
    return false;
  }
};

/**
 * Deletes every text and memory of them for this person. Only the next
 * generation number is kept (no text, no hash), so later saves get new keys.
 * Returns the cleared inbox.
 */
export const clearInbox = async (owner: string): Promise<StoredInbox> => {
  const previous = await loadInbox(owner);
  const cleared = { ...emptyInbox(owner), generation: (previous.generation ?? 0) + 1 };
  try {
    await AsyncStorage.setItem(storageKey(owner), JSON.stringify(cleared));
  } catch {
    // Nothing else depends on it.
  }
  notify();
  return cleared;
};

export const countWaiting = async (owner: string) => (await loadInbox(owner)).items.length;

/* ---- One inbox in memory, however many screens show it ------------------- */

/**
 * The inbox a screen works on, shared by every inbox screen open for the same
 * person. A share that arrives while the inbox is already open can still put a
 * second inbox screen on the stack; if each held its own copy, the one
 * underneath would later write its stale copy back over what was kept or
 * ignored in the other. With one copy in memory there is nothing stale to
 * write: every screen reads and changes the same inbox, its unfinished saves
 * and its "saving" flag. The copy is dropped when the last screen closes, and
 * the next one reads the phone's copy again.
 */
export type InboxSession = {
  inbox: { current: StoredInbox | null };
  /** Saves sent and not seen to finish; kept on disk with the inbox. */
  unconfirmed: { current: UnconfirmedSave[] };
  /** A save is running (from any screen showing this inbox). */
  saving: { current: boolean };
  /** Settles once `inbox` holds the phone's copy; read `inbox.current` after it. */
  ready: Promise<void>;
  views: Set<(inbox: StoredInbox) => void>;
};

const sessions = new Map<string, InboxSession>();

const newSession = (owner: string | null): InboxSession => {
  const session: InboxSession = {
    inbox: { current: null },
    unconfirmed: { current: [] },
    saving: { current: false },
    ready: Promise.resolve(),
    views: new Set(),
  };
  if (owner) {
    session.ready = loadInbox(owner).then((stored) => {
      // Something was shown while it loaded (a clear): that is newer.
      if (!session.inbox.current) {
        session.unconfirmed.current = stored.unconfirmed;
        session.inbox.current = stored;
      }
    });
  }
  return session;
};

/** The person's open inbox, or a new one read from the phone. Signed out: one of its own. */
export const inboxSession = (owner: string | null): InboxSession => {
  if (!owner) return newSession(null);
  const open = sessions.get(owner);
  if (open) return open;
  const session = newSession(owner);
  sessions.set(owner, session);
  return session;
};

/**
 * A screen starts showing the inbox; `view` hears every change to it. Returns
 * the screen's leave; the last to leave lets the copy in memory go.
 */
export const joinInboxSession = (
  owner: string | null,
  session: InboxSession,
  view: (inbox: StoredInbox) => void
) => {
  if (owner && !sessions.has(owner)) sessions.set(owner, session);
  session.views.add(view);
  return () => {
    session.views.delete(view);
    if (owner && session.views.size === 0 && sessions.get(owner) === session) {
      sessions.delete(owner);
    }
  };
};

/** The inbox changed: every screen showing it shows the change. */
export const showInboxSession = (session: InboxSession, next: StoredInbox) => {
  session.inbox.current = next;
  session.views.forEach((view) => view(next));
};

/* ---- Adding and settling (pure) ------------------------------------------ */

export type AddSummary = {
  added: number;
  /** Already waiting, kept or ignored. */
  already: number;
  unreadable: number;
  skipped: Partial<Record<SmsSkipReason, number>>;
  /** Left out because the inbox is full. */
  overflow: number;
};

export const addReadings = (
  inbox: StoredInbox,
  readings: SmsReading[],
  now = Date.now(),
  { origin }: { origin?: InboxItem['origin'] } = {}
): { inbox: StoredInbox; summary: AddSummary } => {
  const summary: AddSummary = { added: 0, already: 0, unreadable: 0, skipped: {}, overflow: 0 };
  const items = [...inbox.items];
  const known = new Set(items.map((item) => item.hash));
  const added = new Set<string>();
  for (const reading of readings) {
    if (reading.kind === 'skipped') {
      summary.skipped[reading.reason] = (summary.skipped[reading.reason] ?? 0) + 1;
      continue;
    }
    if (known.has(reading.hash) || inbox.done[reading.hash]) {
      summary.already += 1;
      continue;
    }
    if (items.length >= MAX_INBOX_ITEMS) {
      summary.overflow += 1;
      continue;
    }
    known.add(reading.hash);
    added.add(reading.hash);
    items.push({
      hash: reading.hash,
      text: reading.text,
      addedAt: now,
      reading: reading.kind === 'transaction' ? reading : null,
      ...(origin ? { origin } : null),
    });
    if (reading.kind === 'unreadable') summary.unreadable += 1;
    else summary.added += 1;
  }
  return { inbox: { ...inbox, items: sortInbox(markTwins(items, added)) }, summary };
};

/** Said on a row that reads like another text already waiting. */
export const TWIN_LABEL = 'Looks like the same payment as another text here';

const sameWord = (a: string | null, b: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Two texts for one payment (a bank's alert and its UPI alert, a text pasted
 * and the same payment read from the messages): the same way, amount and date,
 * and the same account ending or payee. The newer arrival is marked, never
 * dropped: two ₹250 Swiggy orders in a day are real too, so the person decides,
 * and "Keep all" leaves it alone.
 */
const markTwins = (items: InboxItem[], added: Set<string>): InboxItem[] => {
  if (added.size === 0) return items;
  return items.map((item, index) => {
    const reading = item.reading;
    if (!added.has(item.hash) || !reading || item.duplicate) return item;
    const twin = items.some((other, otherIndex) => {
      const theirs = other.reading;
      if (otherIndex === index || !theirs) return false;
      // Of two twins read together, only the second one read is marked.
      if (added.has(other.hash) && otherIndex > index) return false;
      return (
        theirs.direction === reading.direction &&
        theirs.amount === reading.amount &&
        !!reading.date &&
        theirs.date === reading.date &&
        (sameWord(theirs.last4, reading.last4) || sameWord(theirs.merchant, reading.merchant))
      );
    });
    return twin ? { ...item, duplicate: TWIN_LABEL } : item;
  });
};

/**
 * Turning off reading the messages (route A): the texts it read and nobody
 * reviewed leave the phone's inbox. A row with a save that may have gone
 * through stays until it is settled; pasted and shared texts stay too.
 */
export const dropAutoItems = (inbox: StoredInbox, keep: (hash: string) => boolean) => ({
  ...inbox,
  items: inbox.items.filter((item) => item.origin !== 'auto' || keep(item.hash)),
});

const itemDate = (item: InboxItem) => item.reading?.date ?? '';

/** Newest payment first; texts without a date keep the order they came in. */
export const sortInbox = (items: InboxItem[]) =>
  [...items].sort((a, b) => itemDate(b).localeCompare(itemDate(a)) || a.addedAt - b.addedAt);

export const settleItems = (
  inbox: StoredInbox,
  hashes: string[],
  how: InboxDone['how'],
  now = Date.now()
): StoredInbox => {
  const leaving = new Set(hashes);
  const done = { ...inbox.done };
  for (const hash of hashes) done[hash] = { at: now, how };
  return { ...inbox, items: inbox.items.filter((item) => !leaving.has(item.hash)), done };
};

export const updateItem = (
  inbox: StoredInbox,
  hash: string,
  change: (item: InboxItem) => InboxItem
): StoredInbox => ({
  ...inbox,
  items: inbox.items.map((item) => (item.hash === hash ? change(item) : item)),
});

/** One line for what a paste did, e.g. "Added 2 to review · skipped 1 one-time code". */
export const describeAdded = (summary: AddSummary, labels: Record<SmsSkipReason, string>) => {
  const parts: string[] = [];
  const toReview = summary.added + summary.unreadable;
  if (toReview > 0) parts.push(`Added ${toReview} to review`);
  if (summary.unreadable > 0) parts.push(`${summary.unreadable} couldn't be read`);
  if (summary.already > 0) parts.push(`${summary.already} already here`);
  const skipped = Object.entries(summary.skipped) as [SmsSkipReason, number][];
  for (const [reason, count] of skipped) parts.push(`skipped ${count}: ${labels[reason]}`);
  if (summary.overflow > 0)
    parts.push(`${summary.overflow} left out: the inbox is full, review some first`);
  if (parts.length === 0) return 'No bank texts found in that.';
  // "Skipped 1: an offer" when nothing was added: the sentence starts capitalised.
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
};

/** Where the inbox can be opened from: its `?from=` and the opened event's label. */
export const SMS_INBOX_SOURCES = ['settings', 'first_week', 'home', 'share', 'auto_read'] as const;
export type SmsInboxSource = (typeof SMS_INBOX_SOURCES)[number];

/** A `?from=` value as a source, or undefined for anything else. */
export const smsInboxSource = (value: unknown): SmsInboxSource | undefined =>
  (SMS_INBOX_SOURCES as readonly unknown[]).includes(value) ? (value as SmsInboxSource) : undefined;

const FIRST_WEEK_OFFER_KEY = 'finnri.sms-inbox.first-week-offer.v1';

/**
 * Whether the first-week card has made its one offer of the inbox (R9): it is
 * done once tapped or dismissed. A phone that can't read the flag counts it as
 * done, so the offer can't come back on every launch.
 */
export const firstWeekInboxOfferDone = async () => {
  try {
    return (await AsyncStorage.getItem(FIRST_WEEK_OFFER_KEY)) === 'done';
  } catch {
    return true;
  }
};

export const markFirstWeekInboxOfferDone = () =>
  AsyncStorage.setItem(FIRST_WEEK_OFFER_KEY, 'done').catch(() => undefined);

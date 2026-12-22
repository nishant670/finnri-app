import AsyncStorage from '@react-native-async-storage/async-storage';

import type { EntryForm } from '@/components/transactions/TransactionFormModal';
import { ApiError } from '@/lib/api-error';
import { cancelEntryKey, createEntry, type EntryMutationPayload } from '@/lib/entries';
import type { ApiEntry } from '@/lib/transactions';

/**
 * Saves typed on Home that got no answer, kept on the phone and sent again
 * when the connection is back (BL-17, UX-8).
 *
 * The rules are the capture trays' (`lib/tray-save.ts`):
 *
 * - An item is written **before** its first send, so an app killed mid-send
 *   still knows the save may be on the server.
 * - No answer does not mean not saved. An item is only ever resent unchanged,
 *   under its own Idempotency-Key, so the server saves it at most once.
 * - To give up on an item, its key is cancelled first; offline that can't be
 *   done, so discarding waits for a connection.
 * - A save the server keeps failing on (a real 5xx answer, not a missing one)
 *   is parked as `failed` once it has failed `MAX_SERVER_FAILURES` times over
 *   at least `PARK_AFTER_MS`, so the saves behind it still go (BUG-3). A short
 *   outage (a database restart) parks nothing. The person can try it again or
 *   discard it.
 *
 * Only a plain entry is queued (no receipt, split, repeat, EMI plan or
 * refund): those take more than one request.
 */

export const OFFLINE_QUEUE_STORAGE_KEY = 'finnri.offline-queue.v1';

export type QueuedSave = {
  /** The signed-in person's uuid: an item is only ever sent with their session. */
  owner: string;
  idempotencyKey: string;
  payload: EntryMutationPayload;
  createdAt: number;
  /**
   * `waiting`: no answer yet, sent again on the next flush.
   * `attention`: the server refused a resend; kept until the person discards it.
   * `failed`: the server kept failing on it (see `MAX_SERVER_FAILURES`); parked
   *   until the person tries it again or discards it, so the saves behind it can go.
   */
  state: 'waiting' | 'attention' | 'failed';
  /** Why it needs attention, in the server's words, or why it was parked. */
  message?: string;
  /**
   * How many times the server answered this save with an error of its own
   * (a 5xx that is an answer). Missing on items kept before it was counted.
   */
  failures?: number;
  /** When the first of those failures was counted (ms). Missing before one was. */
  firstFailedAt?: number;
};

/**
 * A save is parked only after this many server errors AND once its first one
 * is `PARK_AFTER_MS` old. Until both hold the queue stops and waits, so the
 * order holds while the server is briefly unwell; after, the save steps aside
 * and the rest are sent. Both, because tries come often (the backoff, the app
 * coming back to the front, each new save), so a count alone would park every
 * waiting save in turn during a few-minute restart.
 */
export const MAX_SERVER_FAILURES = 5;
export const PARK_AFTER_MS = 30 * 60_000;

/** Shown under "Couldn't save …" on a parked save. */
export const SERVER_FAILED_MESSAGE = 'Finnri had a problem on its side.';

/** A plain entry, saved in one request. Anything else fails as it does today. */
export const canQueueOffline = (
  form: Pick<EntryForm, 'attachment' | 'splitEnabled' | 'subscriptionEnabled' | 'tag'>,
  { refund }: { refund: unknown }
) =>
  !form.attachment &&
  !form.splitEnabled &&
  !form.subscriptionEnabled &&
  form.tag !== 'EMI' &&
  !refund;

const gatewayStatuses = new Set([408, 502, 503, 504]);

/**
 * The request may never have reached the server: a thrown fetch, a timeout,
 * or the gateway's 502/503/504 (the container not up). Any other status is an
 * answer.
 */
export const gotNoAnswer = (error: unknown) =>
  error instanceof ApiError ? gatewayStatuses.has(error.status) : true;

/**
 * The server answered, and the answer is its own failure (a 500, say). A
 * gateway's 502/503/504 is not one: that is the container not up, no answer.
 */
export const isServerFailure = (error: unknown) =>
  error instanceof ApiError && error.status >= 500 && !gotNoAnswer(error);

const read = async (): Promise<QueuedSave[]> => {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is QueuedSave =>
            !!item &&
            typeof item.owner === 'string' &&
            typeof item.idempotencyKey === 'string' &&
            !!item.payload
        )
      : [];
  } catch {
    return [];
  }
};

/** False when the phone couldn't write it down. */
const write = async (items: QueuedSave[]) => {
  try {
    if (items.length === 0) await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    else await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
};

/**
 * One change at a time, so a flush and a save that land together can't
 * overwrite each other's list.
 */
let tail: Promise<unknown> = Promise.resolve();
const serially = <T>(work: () => Promise<T>): Promise<T> => {
  const run = tail.then(work, work);
  tail = run.catch(() => undefined);
  return run;
};

const update = (change: (items: QueuedSave[]) => QueuedSave[]) =>
  serially(async () => write(change(await read())));

/** This person's waiting saves, oldest first. */
export const listQueued = async (owner: string) =>
  (await read())
    .filter((item) => item.owner === owner)
    .sort((a, b) => a.createdAt - b.createdAt);

/** Whether anyone's saves are still on this phone. */
export const hasQueuedFor = async (owner: string) => (await listQueued(owner)).length > 0;

/**
 * Writes the save down before it is sent. Throws when the phone can't, so the
 * save does not go out unrecorded.
 */
export const recordBeforeSend = async (
  owner: string,
  idempotencyKey: string,
  payload: EntryMutationPayload,
  now = Date.now()
) => {
  const saved = await update((items) => [
    ...items.filter((item) => item.idempotencyKey !== idempotencyKey),
    { owner, idempotencyKey, payload, createdAt: now, state: 'waiting' },
  ]);
  if (!saved) {
    throw new Error(
      "Couldn't keep a record of this save on your phone, so it wasn't sent. Free some space and try again."
    );
  }
};

/** The save got an answer (saved, or refused): it no longer waits. */
export const forgetQueued = (idempotencyKey: string) =>
  update((items) => items.filter((item) => item.idempotencyKey !== idempotencyKey));

const markAttention = (idempotencyKey: string, message: string) =>
  update((items) =>
    items.map((item) =>
      item.idempotencyKey === idempotencyKey ? { ...item, state: 'attention', message } : item
    )
  );

/**
 * Counts one more server failure on a save. Resolves to its count and when the
 * first was, or null when it is gone or the count couldn't be written.
 */
const countServerFailure = (idempotencyKey: string, now: number) =>
  serially(async () => {
    let counted: { failures: number; firstFailedAt: number } | null = null;
    const items = (await read()).map((item) => {
      if (item.idempotencyKey !== idempotencyKey) return item;
      counted = {
        failures: (item.failures ?? 0) + 1,
        // A first failure "in the future" means the clock went back since:
        // start the half hour again from now, or it would never park.
        firstFailedAt:
          item.firstFailedAt === undefined || item.firstFailedAt > now ? now : item.firstFailedAt,
      };
      return { ...item, ...counted };
    });
    // A count the phone couldn't keep isn't a count: nothing parks on it.
    if (!counted || !(await write(items))) return null;
    return counted as { failures: number; firstFailedAt: number };
  });

const markFailed = (idempotencyKey: string) =>
  update((items) =>
    items.map((item) =>
      item.idempotencyKey === idempotencyKey
        ? { ...item, state: 'failed', message: SERVER_FAILED_MESSAGE }
        : item
    )
  );

/**
 * "Try again" on a parked save: it waits again, with its count back at zero,
 * and goes with the next flush. A save that is not parked is left alone.
 */
export const retryFailedQueued = (idempotencyKey: string) =>
  update((items) =>
    items.map((item) =>
      item.idempotencyKey === idempotencyKey && item.state === 'failed'
        ? { ...item, state: 'waiting', failures: 0, firstFailedAt: undefined, message: undefined }
        : item
    )
  );

/**
 * Keys whose first send is still on its way from Home. They are on disk as
 * `waiting`, but a flush leaves them alone: that save will say itself whether
 * it got an answer, and a refused one may be corrected and sent again under
 * the same key.
 */
const firstSends = new Set<string>();

/**
 * The saves that really wait on this phone, oldest first: what `listQueued`
 * has, without one whose first send is still on its way.
 */
export const listSettledQueued = async (owner: string) =>
  (await listQueued(owner)).filter((item) => !firstSends.has(item.idempotencyKey));

/**
 * Runs one save, writing it down just before it goes out when `owner` is set
 * (the save may wait on the phone). `kept` means it got no answer and now
 * waits; an answer of any kind (saved or refused) leaves nothing waiting.
 */
export const saveOrKeepOnPhone = async <T>(
  owner: string | null,
  idempotencyKey: string,
  save: (beforeCreate?: (payload: EntryMutationPayload) => Promise<void>) => Promise<T>
): Promise<{ kept: false; result: T } | { kept: true }> => {
  let recorded = false;
  const beforeCreate = owner
    ? async (payload: EntryMutationPayload) => {
        firstSends.add(idempotencyKey);
        await recordBeforeSend(owner, idempotencyKey, payload);
        recorded = true;
      }
    : undefined;
  try {
    const result = await save(beforeCreate);
    if (recorded) await forgetQueued(idempotencyKey);
    return { kept: false, result };
  } catch (error) {
    if (!recorded) throw error;
    if (!gotNoAnswer(error)) {
      await forgetQueued(idempotencyKey);
      throw error;
    }
    return { kept: true };
  } finally {
    firstSends.delete(idempotencyKey);
  }
};

export type FlushResult = {
  saved: ApiEntry[];
  /** Gone without saving: cancelled before, or saved and deleted since. */
  dropped: number;
  /** Refused, kept for the person to look at. */
  attention: number;
  /** Parked this run after `MAX_SERVER_FAILURES` server errors. */
  failed: number;
  /** Stopped early: no connection, signed out or switched account, or the server busy. */
  stopped: boolean;
};

let flushing: { token: string; owner: string; run: Promise<FlushResult> } | null = null;

/** Resolves once the flush running now, if any, has finished. */
export const flushRunning = async () => {
  await flushing?.run.catch(() => undefined);
};

/**
 * Sends this person's waiting saves, oldest first, one at a time. Only one
 * flush runs at once: a second call for the same session gets the same run,
 * and one for another session (an account switch mid-flush) waits its turn.
 *
 * `stillSignedIn` is asked before each send; once it says no, the rest stay
 * on the phone for that person's next session.
 */
export const flushQueued = (
  token: string,
  owner: string,
  send: typeof createEntry = createEntry,
  stillSignedIn: () => boolean = () => true,
  now: () => number = Date.now
): Promise<FlushResult> => {
  if (flushing && flushing.token === token && flushing.owner === owner) return flushing.run;
  const before = flushing?.run;
  const run = (async () => {
    await before?.catch(() => undefined);
    const result: FlushResult = { saved: [], dropped: 0, attention: 0, failed: 0, stopped: false };
    for (const { idempotencyKey } of await listQueued(owner)) {
      // Read again: it may have been discarded while the ones before it went.
      const item = (await listSettledQueued(owner)).find(
        (queued) => queued.idempotencyKey === idempotencyKey
      );
      if (item?.state !== 'waiting') continue;
      if (!stillSignedIn()) {
        result.stopped = true;
        break;
      }
      try {
        result.saved.push(await send(token, item.payload, item.idempotencyKey));
        await forgetQueued(item.idempotencyKey);
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          (error.code === 'entry_key_cancelled' || error.code === 'entry_deleted')
        ) {
          // Settled: never saved, or saved and deleted since. Either way, not again.
          await forgetQueued(item.idempotencyKey);
          result.dropped += 1;
          continue;
        }
        if (isServerFailure(error)) {
          // The server answered with its own failure. For a while, wait and
          // keep the order; after that this save steps aside so the ones
          // behind it are not held up for ever by one it can't take.
          const at = now();
          const counted = await countServerFailure(item.idempotencyKey, at);
          if (
            counted &&
            counted.failures >= MAX_SERVER_FAILURES &&
            at - counted.firstFailedAt >= PARK_AFTER_MS
          ) {
            // Not written down, not parked: it would stay waiting while the
            // saves behind it jumped it. Stop, as for any server error.
            if (!(await markFailed(item.idempotencyKey))) {
              result.stopped = true;
              break;
            }
            result.failed += 1;
            continue;
          }
          result.stopped = true;
          break;
        }
        if (
          gotNoAnswer(error) ||
          !(error instanceof ApiError) ||
          error.status === 401 ||
          error.status === 429
        ) {
          // Try again later; the rest wait behind it so the order holds.
          result.stopped = true;
          break;
        }
        // Refused. The first send may still have landed, so it is kept until
        // the person discards it (which settles the key first).
        // Same for a refusal the phone couldn't write down: it stays waiting
        // and is resent (and refused) next time, so the order still holds.
        if (!(await markAttention(item.idempotencyKey, error.message))) {
          result.stopped = true;
          break;
        }
        result.attention += 1;
      }
    }
    return result;
  })().finally(() => {
    if (flushing?.run === run) flushing = null;
  });
  flushing = { token, owner, run };
  return run;
};

export type DiscardResult =
  /** Cancelled on the server: it will never be saved. */
  | 'discarded'
  /** It had been saved after all; that entry stays. */
  | 'already_saved'
  /** Couldn't reach the server; still waiting. */
  | 'offline';

/**
 * Gives up on a waiting save. Its key is cancelled first, so a send still on
 * its way can't save it afterwards.
 */
export const discardQueued = async (
  token: string,
  idempotencyKey: string,
  cancel: typeof cancelEntryKey = cancelEntryKey
): Promise<DiscardResult> => {
  const settled = await cancel(token, idempotencyKey);
  if (settled.state === 'unknown') return 'offline';
  await forgetQueued(idempotencyKey);
  return settled.state === 'saved' ? 'already_saved' : 'discarded';
};

/** Forgets every save this person left on the phone (an explicit discard at sign-out). */
export const dropAllQueued = (owner: string) =>
  update((items) => items.filter((item) => item.owner !== owner));

/** Test seam: waits for every change in flight. */
export const settledForTests = () => tail;

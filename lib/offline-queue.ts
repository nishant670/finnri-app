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
   */
  state: 'waiting' | 'attention';
  /** Why it needs attention, in the server's words. */
  message?: string;
};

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
  }
};

export type FlushResult = {
  saved: ApiEntry[];
  /** Gone without saving: cancelled before, or saved and deleted since. */
  dropped: number;
  /** Refused, kept for the person to look at. */
  attention: number;
  /** Stopped early: no connection, signed out, or the server busy. */
  stopped: boolean;
};

let flushing: Promise<FlushResult> | null = null;

/**
 * Sends this person's waiting saves, oldest first, one at a time. A second
 * call while one runs gets the same run.
 */
export const flushQueued = (
  token: string,
  owner: string,
  send: typeof createEntry = createEntry
): Promise<FlushResult> => {
  if (flushing) return flushing;
  flushing = (async () => {
    const result: FlushResult = { saved: [], dropped: 0, attention: 0, stopped: false };
    for (const item of await listQueued(owner)) {
      if (item.state !== 'waiting') continue;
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
        if (
          gotNoAnswer(error) ||
          !(error instanceof ApiError) ||
          error.status === 401 ||
          error.status === 429 ||
          error.status >= 500
        ) {
          // Try again later; the rest wait behind it so the order holds.
          result.stopped = true;
          break;
        }
        // Refused. The first send may still have landed, so it is kept until
        // the person discards it (which settles the key first).
        await markAttention(item.idempotencyKey, error.message);
        result.attention += 1;
      }
    }
    return result;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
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

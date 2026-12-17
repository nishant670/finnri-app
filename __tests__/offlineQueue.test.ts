import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError } from '@/lib/api-error';
import type { EntryMutationPayload, EntryKeyCancel } from '@/lib/entries';
import {
  canQueueOffline,
  discardQueued,
  dropAllQueued,
  flushQueued,
  gotNoAnswer,
  isServerFailure,
  listQueued,
  MAX_SERVER_FAILURES,
  OFFLINE_QUEUE_STORAGE_KEY,
  PARK_AFTER_MS,
  recordBeforeSend,
  retryFailedQueued,
  saveOrKeepOnPhone,
  SERVER_FAILED_MESSAGE,
} from '@/lib/offline-queue';
import type { ApiEntry } from '@/lib/transactions';

const payload = (amount: string, title = 'Lunch'): EntryMutationPayload => ({
  title,
  amount,
  currency: 'INR',
  account_id: 7,
  type: 'expense',
  mode: 'upi',
  category: 'Food',
  notes: '',
  merchant: '',
  tag: null,
  date: '2026-11-30',
});

/**
 * A server that saves each Idempotency-Key once and answers a resend with the
 * first entry, like `POST /v1/entries`. `fail` decides what one call does.
 */
const fakeServer = () => {
  const saved = new Map<string, ApiEntry>();
  let nextId = 1;
  let fail: (key: string, call: number) => Error | 'lose-reply' | null = () => null;
  let calls = 0;
  const send = jest.fn(async (_token: string, body: EntryMutationPayload, key: string) => {
    calls += 1;
    const outcome = fail(key, calls);
    if (outcome instanceof Error) throw outcome;
    const entry =
      saved.get(key) ?? ({ id: nextId++, title: body.title, amount: body.amount } as unknown as ApiEntry);
    saved.set(key, entry);
    if (outcome === 'lose-reply') throw new TypeError('Network request failed');
    return entry;
  });
  return {
    saved,
    send,
    failWith: (rule: typeof fail) => {
      fail = rule;
    },
  };
};

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

describe('what may wait on the phone', () => {
  const plain = { attachment: null, splitEnabled: false, subscriptionEnabled: false, tag: 'General' };

  it('takes only a plain entry', () => {
    expect(canQueueOffline(plain, { refund: null })).toBe(true);
    expect(canQueueOffline({ ...plain, attachment: 'file:///r.jpg' }, { refund: null })).toBe(false);
    expect(canQueueOffline({ ...plain, splitEnabled: true }, { refund: null })).toBe(false);
    expect(canQueueOffline({ ...plain, subscriptionEnabled: true }, { refund: null })).toBe(false);
    expect(canQueueOffline({ ...plain, tag: 'EMI' }, { refund: null })).toBe(false);
    expect(canQueueOffline(plain, { refund: { amount: 100 } })).toBe(false);
  });

  it('counts only a missing answer as no answer', () => {
    expect(gotNoAnswer(new TypeError('Network request failed'))).toBe(true);
    expect(gotNoAnswer(new Error("Finnri didn't answer in time."))).toBe(true);
    for (const status of [408, 502, 503, 504]) expect(gotNoAnswer(new ApiError('x', status))).toBe(true);
    for (const status of [400, 401, 409, 422, 429, 500]) expect(gotNoAnswer(new ApiError('x', status))).toBe(false);
  });
});

describe('offline queue', () => {
  it('writes a save down before it is sent and keeps it across a restart', async () => {
    await recordBeforeSend('me', 'k1', payload('250'), 1);
    // A restart only has the disk.
    const raw = JSON.parse((await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)) ?? '[]');
    expect(raw).toHaveLength(1);
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'k1', state: 'waiting', owner: 'me' }),
    ]);
  });

  it('refuses to send when the phone cannot write it down', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(recordBeforeSend('me', 'k1', payload('250'))).rejects.toThrow(/wasn't sent/);
    expect(await listQueued('me')).toEqual([]);
  });

  it('saves once when the first reply was lost and the save is sent again', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('250'));
    server.failWith((_key, call) => (call === 1 ? 'lose-reply' : null));
    await expect(server.send('t', payload('250'), 'k1')).rejects.toThrow('Network request failed');

    const result = await flushQueued('t', 'me', server.send);

    expect(server.saved.size).toBe(1);
    expect(result.saved).toHaveLength(1);
    expect(server.send).toHaveBeenLastCalledWith('t', payload('250'), 'k1');
    expect(await listQueued('me')).toEqual([]);
  });

  it('sends oldest first and stops at the first save with no answer, keeping the rest', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'old', payload('100'), 1);
    await recordBeforeSend('me', 'mid', payload('200'), 2);
    await recordBeforeSend('me', 'new', payload('300'), 3);
    server.failWith((key) => (key === 'mid' ? new TypeError('Network request failed') : null));

    const result = await flushQueued('t', 'me', server.send);

    expect(server.send.mock.calls.map((call) => call[2])).toEqual(['old', 'mid']);
    expect(result).toEqual(expect.objectContaining({ stopped: true, attention: 0 }));
    expect((await listQueued('me')).map((item) => item.idempotencyKey)).toEqual(['mid', 'new']);
  });

  it.each([401, 429, 500, 503])('keeps everything and stops on %i', async (status) => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    await recordBeforeSend('me', 'k2', payload('200'), 2);
    server.failWith(() => new ApiError('busy', status));

    const result = await flushQueued('t', 'me', server.send);

    expect(result.stopped).toBe(true);
    expect(server.send).toHaveBeenCalledTimes(1);
    expect(await listQueued('me')).toHaveLength(2);
  });

  it.each(['entry_key_cancelled', 'entry_deleted'])('lets go of a save the server settled (%s)', async (code) => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'));
    server.failWith(() => new ApiError('settled', 409, code));

    const result = await flushQueued('t', 'me', server.send);

    expect(result.dropped).toBe(1);
    expect(await listQueued('me')).toEqual([]);
  });

  it('keeps a refused save for the person, and does not send it again', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    await recordBeforeSend('me', 'k2', payload('200'), 2);
    server.failWith((key) => (key === 'k1' ? new ApiError('That account was deleted.', 422) : null));

    const first = await flushQueued('t', 'me', server.send);
    expect(first).toEqual(expect.objectContaining({ attention: 1, stopped: false }));
    expect(first.saved).toHaveLength(1);
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'k1', state: 'attention', message: 'That account was deleted.' }),
    ]);

    server.send.mockClear();
    await flushQueued('t', 'me', server.send);
    expect(server.send).not.toHaveBeenCalled();
  });

  it('runs one flush at a time', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    await recordBeforeSend('me', 'k2', payload('200'), 2);

    const [a, b] = await Promise.all([
      flushQueued('t', 'me', server.send),
      flushQueued('t', 'me', server.send),
    ]);

    expect(a).toBe(b);
    expect(server.send).toHaveBeenCalledTimes(2);
    expect(server.saved.size).toBe(2);
  });

  it("never sends one person's saves with another's session", async () => {
    const server = fakeServer();
    await recordBeforeSend('alice', 'a1', payload('100'), 1);
    await recordBeforeSend('bob', 'b1', payload('200'), 2);

    await flushQueued('bob-token', 'bob', server.send);

    expect(server.send.mock.calls.map((call) => [call[0], call[2]])).toEqual([['bob-token', 'b1']]);
    expect(await listQueued('alice')).toHaveLength(1);

    await dropAllQueued('alice');
    expect(await listQueued('alice')).toEqual([]);
  });

  it('a save recorded during a flush is not lost', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.send.mockImplementationOnce(async () => {
      await gate;
      return { id: 1 } as unknown as ApiEntry;
    });

    const flushing = flushQueued('t', 'me', server.send);
    await recordBeforeSend('me', 'k2', payload('200'), 2);
    release();
    await flushing;

    expect((await listQueued('me')).map((item) => item.idempotencyKey)).toEqual(['k2']);
  });
});

describe('a save the server keeps failing on (BUG-3)', () => {
  const failures = async (key: string) =>
    (await listQueued('me')).find((item) => item.idempotencyKey === key)?.failures;

  it('counts only a server error that is an answer', () => {
    expect(isServerFailure(new ApiError('boom', 500))).toBe(true);
    expect(isServerFailure(new ApiError('boom', 501))).toBe(true);
    for (const status of [502, 503, 504, 408, 401, 429, 422]) {
      expect(isServerFailure(new ApiError('x', status))).toBe(false);
    }
    expect(isServerFailure(new TypeError('Network request failed'))).toBe(false);
  });

  /** A flush at `at` ms. */
  const flushAt = (server: ReturnType<typeof fakeServer>, at: number) =>
    flushQueued('t', 'me', server.send, () => true, () => at);
  const MINUTE = 60_000;

  /** Fails `key` enough times, over long enough, that the next failure parks it. */
  const failUntilParked = async (server: ReturnType<typeof fakeServer>) => {
    for (let attempt = 0; attempt < MAX_SERVER_FAILURES - 1; attempt += 1) {
      await flushAt(server, attempt * MINUTE);
    }
    return flushAt(server, PARK_AFTER_MS);
  };

  it('keeps waiting, in order, however many errors come inside 30 minutes', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    await recordBeforeSend('me', 'good', payload('200'), 2);
    server.failWith((key) => (key === 'bad' ? new ApiError('Something broke', 500) : null));

    // A database restart: a try every half minute for 29 minutes.
    for (let at = 0; at < PARK_AFTER_MS; at += MINUTE / 2) {
      const result = await flushAt(server, at);
      expect(result).toEqual(expect.objectContaining({ stopped: true, failed: 0 }));
    }

    expect(server.send.mock.calls.map((call) => call[2])).not.toContain('good');
    expect((await listQueued('me')).map((item) => [item.idempotencyKey, item.state])).toEqual([
      ['bad', 'waiting'],
      ['good', 'waiting'],
    ]);
    expect(await failures('bad')).toBe(PARK_AFTER_MS / (MINUTE / 2));
    expect((await listQueued('me'))[0].firstFailedAt).toBe(0);
  });

  it('keeps waiting past 30 minutes until it has failed 5 times', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    server.failWith(() => new ApiError('Something broke', 500));

    await flushAt(server, 0);
    const late = await flushAt(server, PARK_AFTER_MS * 2);

    expect(late).toEqual(expect.objectContaining({ stopped: true, failed: 0 }));
    expect((await listQueued('me'))[0].state).toBe('waiting');
  });

  it('parks it once both hold, and sends the rest', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    await recordBeforeSend('me', 'good', payload('200'), 2);
    server.failWith((key) => (key === 'bad' ? new ApiError('Something broke', 500) : null));

    const last = await failUntilParked(server);

    expect(last).toEqual(expect.objectContaining({ stopped: false, failed: 1 }));
    expect(last.saved).toHaveLength(1);
    expect(server.saved.has('good')).toBe(true);
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({
        idempotencyKey: 'bad',
        state: 'failed',
        failures: MAX_SERVER_FAILURES,
        message: SERVER_FAILED_MESSAGE,
      }),
    ]);

    // Parked: a later flush leaves it alone, and new saves still go.
    server.send.mockClear();
    await recordBeforeSend('me', 'later', payload('300'), 3);
    await flushAt(server, PARK_AFTER_MS * 2);
    expect(server.send.mock.calls.map((call) => call[2])).toEqual(['later']);
  });

  it('starts the half hour again when the clock went back', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    server.failWith(() => new ApiError('Something broke', 500));
    const future = 10 * PARK_AFTER_MS;
    for (let attempt = 0; attempt < MAX_SERVER_FAILURES - 1; attempt += 1) {
      await flushAt(server, future + attempt * MINUTE);
    }

    // The clock goes back an hour before the first failure was counted.
    const back = future - 2 * PARK_AFTER_MS;
    await flushAt(server, back);
    expect((await listQueued('me'))[0]).toEqual(
      expect.objectContaining({ state: 'waiting', firstFailedAt: back })
    );

    const result = await flushAt(server, back + PARK_AFTER_MS);
    expect(result.failed).toBe(1);
    expect((await listQueued('me'))[0].state).toBe('failed');
  });

  it('does not let the saves behind it jump a park that was not written down', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    await recordBeforeSend('me', 'good', payload('200'), 2);
    server.failWith((key) => (key === 'bad' ? new ApiError('Something broke', 500) : null));
    for (let attempt = 0; attempt < MAX_SERVER_FAILURES - 1; attempt += 1) {
      await flushAt(server, attempt * MINUTE);
    }

    // The count is written; the park is not.
    const write = (AsyncStorage.setItem as jest.Mock).getMockImplementation()!;
    jest
      .spyOn(AsyncStorage, 'setItem')
      .mockImplementationOnce(write)
      .mockRejectedValueOnce(new Error('disk full'));
    const result = await flushAt(server, PARK_AFTER_MS);
    expect(await failures('bad')).toBe(MAX_SERVER_FAILURES);

    expect(result).toEqual(expect.objectContaining({ stopped: true, failed: 0 }));
    expect(server.saved.has('good')).toBe(false);
    expect((await listQueued('me')).map((item) => [item.idempotencyKey, item.state])).toEqual([
      ['bad', 'waiting'],
      ['good', 'waiting'],
    ]);
  });

  it('does not let the saves behind it jump a refusal that was not written down', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'refused', payload('100'), 1);
    await recordBeforeSend('me', 'good', payload('200'), 2);
    server.failWith((key) => (key === 'refused' ? new ApiError('That account was deleted.', 422) : null));

    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    const result = await flushQueued('t', 'me', server.send);

    expect(result).toEqual(expect.objectContaining({ stopped: true, attention: 0 }));
    expect(server.saved.has('good')).toBe(false);
    expect((await listQueued('me')).map((item) => item.state)).toEqual(['waiting', 'waiting']);
  });

  it('parks nothing on a count the phone could not write down', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'bad', payload('100'), 1);
    await recordBeforeSend('me', 'good', payload('200'), 2);
    server.failWith((key) => (key === 'bad' ? new ApiError('Something broke', 500) : null));
    for (let attempt = 0; attempt < MAX_SERVER_FAILURES - 1; attempt += 1) {
      await flushAt(server, attempt * MINUTE);
    }

    // The one write this flush makes is the count.
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    const result = await flushAt(server, PARK_AFTER_MS);

    expect(result).toEqual(expect.objectContaining({ stopped: true, failed: 0 }));
    expect(server.saved.has('good')).toBe(false);
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'bad', state: 'waiting', failures: MAX_SERVER_FAILURES - 1 }),
      expect.objectContaining({ idempotencyKey: 'good', state: 'waiting' }),
    ]);
  });

  it.each([
    ['502', () => new ApiError('Bad gateway', 502)],
    ['503', () => new ApiError('Unavailable', 503)],
    ['504', () => new ApiError('Timeout', 504)],
    ['no connection', () => new TypeError('Network request failed')],
    ['401', () => new ApiError('Signed out', 401)],
    ['429', () => new ApiError('Slow down', 429)],
  ])('never counts %s, however often', async (_name, error) => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    server.failWith(() => error());

    for (let attempt = 0; attempt < MAX_SERVER_FAILURES * 2; attempt += 1) {
      expect((await flushQueued('t', 'me', server.send)).stopped).toBe(true);
    }

    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'k1', state: 'waiting' }),
    ]);
    expect(await failures('k1')).toBeUndefined();
  });

  it('leaves nothing once it saves after a few failures', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    server.failWith((_key, call) => (call <= 2 ? new ApiError('boom', 500) : null));

    await flushQueued('t', 'me', server.send);
    await flushQueued('t', 'me', server.send);
    const result = await flushQueued('t', 'me', server.send);

    expect(result.saved).toHaveLength(1);
    expect(await listQueued('me')).toEqual([]);
  });

  it('"Try again" makes a parked save wait again from zero, and it is sent', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    server.failWith(() => new ApiError('boom', 500));
    await failUntilParked(server);
    expect((await listQueued('me'))[0].state).toBe('failed');

    await retryFailedQueued('k1');
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'k1', state: 'waiting', failures: 0 }),
    ]);
    expect((await listQueued('me'))[0].message).toBeUndefined();
    expect((await listQueued('me'))[0].firstFailedAt).toBeUndefined();

    server.failWith(() => null);
    const result = await flushQueued('t', 'me', server.send);
    expect(result.saved).toHaveLength(1);
    expect(await listQueued('me')).toEqual([]);
  });

  it('"Try again" leaves a refused save as it is', async () => {
    const server = fakeServer();
    await recordBeforeSend('me', 'k1', payload('100'), 1);
    server.failWith(() => new ApiError('That account was deleted.', 422));
    await flushQueued('t', 'me', server.send);

    await retryFailedQueued('k1');

    expect((await listQueued('me'))[0]).toEqual(
      expect.objectContaining({ state: 'attention', message: 'That account was deleted.' })
    );
  });

  it('loads a save kept before failures were counted, and counts from there', async () => {
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        { owner: 'me', idempotencyKey: 'old', payload: payload('100'), createdAt: 1, state: 'waiting' },
      ])
    );
    expect(await listQueued('me')).toEqual([
      expect.objectContaining({ idempotencyKey: 'old', state: 'waiting' }),
    ]);

    const server = fakeServer();
    server.failWith(() => new ApiError('boom', 500));
    await flushQueued('t', 'me', server.send);

    expect(await failures('old')).toBe(1);
  });
});

describe('discarding a waiting save', () => {
  const cancelling = (state: EntryKeyCancel) => jest.fn(async () => state);

  it('cancels the key first, then forgets it', async () => {
    await recordBeforeSend('me', 'k1', payload('100'));
    const cancel = cancelling({ state: 'cancelled' });
    expect(await discardQueued('t', 'k1', cancel)).toBe('discarded');
    expect(cancel).toHaveBeenCalledWith('t', 'k1');
    expect(await listQueued('me')).toEqual([]);
  });

  it('says so when it was saved after all', async () => {
    await recordBeforeSend('me', 'k1', payload('100'));
    const cancel = cancelling({ state: 'saved', entry: { id: 9 } as unknown as ApiEntry });
    expect(await discardQueued('t', 'k1', cancel)).toBe('already_saved');
    expect(await listQueued('me')).toEqual([]);
  });

  it('keeps it when the server cannot be reached', async () => {
    await recordBeforeSend('me', 'k1', payload('100'));
    expect(await discardQueued('t', 'k1', cancelling({ state: 'unknown' }))).toBe('offline');
    expect(await listQueued('me')).toHaveLength(1);
  });
});

describe("Home's save: send, or keep it on the phone", () => {
  it('writes nothing for a save that may not wait', async () => {
    const save = jest.fn(async (beforeCreate?: unknown) => (beforeCreate ? 'hooked' : 'plain'));
    expect(await saveOrKeepOnPhone(null, 'k1', save)).toEqual({ kept: false, result: 'plain' });
    expect(await listQueued('me')).toEqual([]);
  });

  it('leaves nothing waiting once the save is answered', async () => {
    const outcome = await saveOrKeepOnPhone('me', 'k1', async (beforeCreate) => {
      await beforeCreate?.(payload('250'));
      expect(await listQueued('me')).toHaveLength(1); // on disk while in flight
      return 'entry';
    });
    expect(outcome).toEqual({ kept: false, result: 'entry' });
    expect(await listQueued('me')).toEqual([]);
  });

  it('keeps a save that got no answer, and a later flush sends it once', async () => {
    const server = fakeServer();
    server.failWith((_key, call) => (call === 1 ? 'lose-reply' : null));
    const outcome = await saveOrKeepOnPhone('me', 'k1', async (beforeCreate) => {
      await beforeCreate?.(payload('250'));
      return server.send('t', payload('250'), 'k1');
    });
    expect(outcome).toEqual({ kept: true });
    expect(await listQueued('me')).toHaveLength(1);

    await flushQueued('t', 'me', server.send);
    expect(server.saved.size).toBe(1);
    expect(await listQueued('me')).toEqual([]);
  });

  it('passes a refusal on and keeps nothing', async () => {
    const refusal = new ApiError('Amount is required.', 422);
    await expect(
      saveOrKeepOnPhone('me', 'k1', async (beforeCreate) => {
        await beforeCreate?.(payload('250'));
        throw refusal;
      })
    ).rejects.toBe(refusal);
    expect(await listQueued('me')).toEqual([]);
  });

  it('passes on a failure before the save went out, and keeps nothing', async () => {
    const noUpload = new TypeError('Network request failed');
    await expect(
      saveOrKeepOnPhone('me', 'k1', async () => {
        throw noUpload; // e.g. the duplicate check, before beforeCreate
      })
    ).rejects.toBe(noUpload);
    expect(await listQueued('me')).toEqual([]);
  });
});

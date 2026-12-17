/**
 * MOB-6: a save kept on the phone sends by itself once the network is back,
 * while the app stays open. The real hook, queue and session store; only the
 * request itself is fake.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { useAuthStore, type User } from '@/hooks/use-auth-store';
import { RETRY_FIRST_MS, RETRY_MAX_MS, useOfflineQueue } from '@/hooks/use-offline-queue';
import { ApiError } from '@/lib/api-error';
import { createEntry, type EntryMutationPayload } from '@/lib/entries';
import {
  dropAllQueued,
  flushQueued,
  listQueued,
  PARK_AFTER_MS,
  recordBeforeSend,
  saveOrKeepOnPhone,
} from '@/lib/offline-queue';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

jest.mock('@/lib/entries', () => ({
  ...jest.requireActual('@/lib/entries'),
  createEntry: jest.fn(),
}));
jest.mock('@/lib/transaction-events', () => ({
  ...jest.requireActual('@/lib/transaction-events'),
  notifyTransactionsChanged: jest.fn(),
}));

const send = createEntry as jest.MockedFunction<typeof createEntry>;
const changed = notifyTransactionsChanged as jest.Mock;

const payload = (amount: string) =>
  ({ title: 'Lunch', amount, currency: 'INR', type: 'expense' }) as EntryMutationPayload;
const offline = () => new TypeError('Network request failed');

/** The server: one entry per key, however often it is sent. */
const saved = new Map<string, string>();
let online = true;
const answer = async (token: string, _body: EntryMutationPayload, key: string) => {
  if (!online) throw offline();
  if (!saved.has(key)) saved.set(key, token);
  return { id: [...saved.keys()].indexOf(key) + 1 } as never;
};
const sends = () => send.mock.calls.map(([token, , key]) => `${token}:${key}`);

let listeners = new Set<(state: AppStateStatus) => void>();
const originalState = Object.getOwnPropertyDescriptor(AppState, 'currentState');
const setState = (state: AppStateStatus) =>
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });
const goTo = (state: AppStateStatus) =>
  act(async () => {
    setState(state);
    listeners.forEach((listener) => listener(state));
    await jest.advanceTimersByTimeAsync(0);
  });
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/**
 * Retry timers pending now. Jest's own count includes React's scheduler, so
 * only timers at least as long as the first retry are counted.
 */
const pending = new Set<unknown>();
const retryTimers = () => pending.size;
const watchTimers = () => {
  pending.clear();
  const { setTimeout: set, clearTimeout: clear } = globalThis;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
    const id: unknown = set(() => {
      pending.delete(id);
      run();
    }, ms);
    if ((ms ?? 0) >= RETRY_FIRST_MS) pending.add(id);
    return id;
  }) as unknown as typeof setTimeout);
  jest.spyOn(globalThis, 'clearTimeout').mockImplementation(((id: unknown) => {
    pending.delete(id);
    clear(id as ReturnType<typeof setTimeout>);
  }) as unknown as typeof clearTimeout);
};

const signIn = (uuid: string | null) => {
  if (uuid) useAuthStore.setState({ user: { uuid } as User, token: `${uuid}-token` });
  else useAuthStore.setState({ user: null, token: null });
};

/** Home, as far as the queue is concerned. Counts its renders. */
let renders = 0;
const openHome = async () => {
  const home = await renderHook(() => {
    renders += 1;
    const { token, user } = useAuthStore();
    return useOfflineQueue(token, user?.uuid);
  });
  await wait(0);
  return home;
};

/** Saves from Home with no connection, as `handleConfirmEntry` does. */
const saveOffline = async (home: Awaited<ReturnType<typeof openHome>>, key: string) => {
  await act(async () => {
    const outcome = await saveOrKeepOnPhone('me', key, async (beforeCreate) => {
      await beforeCreate?.(payload('250'));
      throw offline();
    });
    expect(outcome.kept).toBe(true);
    await home.result.current.noteKept();
  });
};

beforeEach(async () => {
  jest.useFakeTimers();
  watchTimers();
  await AsyncStorage.clear();
  listeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    listener: (state: AppStateStatus) => void
  ) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  }) as unknown as typeof AppState.addEventListener);
  setState('active');
  saved.clear();
  online = true;
  send.mockReset().mockImplementation(answer);
  changed.mockClear();
  renders = 0;
  signIn('me');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  if (originalState) Object.defineProperty(AppState, 'currentState', originalState);
});

describe('sending by itself when the network is back', () => {
  it('sends a save made offline without leaving the screen', async () => {
    const home = await openHome();
    expect(retryTimers()).toBe(0);
    online = false;
    await saveOffline(home, 'k1');
    expect(home.result.current.items).toHaveLength(1);

    await wait(RETRY_FIRST_MS);
    expect(sends()).toEqual(['me-token:k1']);
    expect(saved.size).toBe(0);

    online = true;
    await wait(RETRY_FIRST_MS * 2);
    expect([...saved.keys()]).toEqual(['k1']);
    expect(home.result.current.items).toEqual([]);
    expect(await listQueued('me')).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(retryTimers()).toBe(0);
  });

  it('is quiet when a try gets nowhere: Home does not even re-render', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    const before = renders;

    await wait(RETRY_FIRST_MS * 10);

    expect(send.mock.calls.length).toBeGreaterThan(1);
    expect(renders).toBe(before);
    expect(home.result.current.isSending).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('backoff', () => {
  /** Waits for the next try and returns how long it took. */
  const nextGap = async () => {
    const calls = send.mock.calls.length;
    for (let waited = 1000; waited <= RETRY_MAX_MS * 2; waited += 1000) {
      await wait(1000);
      if (send.mock.calls.length > calls) return waited;
    }
    throw new Error('no try');
  };

  it('doubles to a cap', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    expect([await nextGap(), await nextGap(), await nextGap(), await nextGap(), await nextGap()]).toEqual([
      15_000, 30_000, 60_000, 120_000, 120_000,
    ]);
  });

  it('starts again on a new offline save, and on coming back to the app', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    await nextGap();
    await nextGap();
    await saveOffline(home, 'k2');
    expect(await nextGap()).toBe(RETRY_FIRST_MS);
    expect(await nextGap()).toBe(RETRY_FIRST_MS * 2);

    await goTo('background');
    await goTo('active');
    expect(await nextGap()).toBe(RETRY_FIRST_MS);
  });

  it('starts again after a save gets through, when one behind it did not', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    await wait(1);
    await saveOffline(home, 'k2');
    await nextGap();
    await nextGap();
    online = true;
    send.mockImplementation(async (token, body, key) => {
      if (key === 'k2') throw offline();
      return answer(token, body, key);
    });
    await nextGap(); // k1 goes, k2 does not
    expect([...saved.keys()]).toEqual(['k1']);
    expect(await nextGap()).toBe(RETRY_FIRST_MS);
  });

  it('keeps a save recorded while a flush was running, and sends it next', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    online = true;
    let release = () => undefined as void;
    send.mockImplementationOnce(async (token, body, key) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return answer(token, body, key);
    });
    await wait(RETRY_FIRST_MS);
    await saveOffline(home, 'k2');
    release();
    await wait(RETRY_FIRST_MS);
    expect([...saved.keys()]).toEqual(['k1', 'k2']);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('no timer without a reason', () => {
  it('none when the queue is empty', async () => {
    await openHome();
    expect(retryTimers()).toBe(0);
  });

  it('none in the background, and a try at once on return', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    expect(retryTimers()).toBe(1);
    await goTo('background');
    expect(retryTimers()).toBe(0);
    await wait(RETRY_MAX_MS * 5);
    expect(send).not.toHaveBeenCalled();

    online = true;
    await goTo('active');
    expect([...saved.keys()]).toEqual(['k1']);
  });

  it('none when the app left during a try', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    let fail = () => undefined as void;
    send.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(offline());
        })
    );
    await wait(RETRY_FIRST_MS);
    await goTo('background');
    fail();
    await wait(0);
    expect(retryTimers()).toBe(0);
  });

  it('none when signed out, or once Home is gone', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    await act(async () => signIn(null));
    await wait(0);
    expect(retryTimers()).toBe(0);
    expect(home.result.current.items).toEqual([]);

    await act(async () => signIn('me'));
    await wait(0);
    expect(retryTimers()).toBe(1);
    await home.unmount();
    expect(retryTimers()).toBe(0);
    expect(await listQueued('me')).toHaveLength(1);
  });

  it('leaves a refused save alone', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    online = true;
    send.mockRejectedValue(new ApiError('That account was deleted.', 422));
    await wait(RETRY_FIRST_MS);
    expect(home.result.current.items).toEqual([
      expect.objectContaining({ state: 'attention', message: 'That account was deleted.' }),
    ]);
    expect(retryTimers()).toBe(0);

    await wait(RETRY_MAX_MS * 5);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('a save the server keeps failing on (BUG-3)', () => {
  const failOn = (bad: string) =>
    send.mockImplementation(async (token, body, key) => {
      if (key === bad) throw new ApiError('Something broke', 500);
      return answer(token, body, key);
    });

  /** Quiet tries, backing off, for longer than parking needs. */
  const outlastParking = async () => {
    for (let waited = 0; waited <= PARK_AFTER_MS + RETRY_MAX_MS; waited += RETRY_MAX_MS) {
      await wait(RETRY_MAX_MS);
    }
  };

  it('is still waiting, and first in line, after a few minutes of errors', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'bad');
    await saveOffline(home, 'good');
    online = true;
    failOn('bad');

    await wait(10 * 60_000);
    expect(saved.has('good')).toBe(false);
    expect(home.result.current.items.map((item) => item.state)).toEqual(['waiting', 'waiting']);
  });

  it('is parked after half an hour, the save behind it goes, and "Try again" sends it', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'bad');
    await saveOffline(home, 'good');
    online = true;
    failOn('bad');

    await outlastParking();
    expect(saved.has('good')).toBe(true);
    expect(home.result.current.items).toEqual([
      expect.objectContaining({ idempotencyKey: 'bad', state: 'failed' }),
    ]);
    // Nothing waits, so nothing is tried again by itself.
    expect(retryTimers()).toBe(0);
    const callsWhenParked = send.mock.calls.length;
    await wait(RETRY_MAX_MS * 3);
    expect(send).toHaveBeenCalledTimes(callsWhenParked);

    send.mockImplementation(answer);
    await act(async () => {
      await home.result.current.retryFailed('bad');
    });
    expect(saved.has('bad')).toBe(true);
    expect(home.result.current.items).toEqual([]);
    expect(await listQueued('me')).toEqual([]);
  });

  it('"Try again" while a flush is running still sends it', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'bad');
    await saveOffline(home, 'slow');
    online = true;
    failOn('bad');
    await outlastParking();
    expect(home.result.current.items.map((item) => item.state)).toEqual(['failed']);

    // Another save waits; its send hangs, so a flush is running when Try again lands.
    online = false;
    await saveOffline(home, 'later');
    online = true;
    let release = () => {};
    send.mockImplementation(async (token, body, key) => {
      if (key === 'later') await new Promise<void>((resolve) => (release = resolve));
      return answer(token, body, key);
    });
    await act(async () => {
      void home.result.current.flush();
      await jest.advanceTimersByTimeAsync(0);
    });

    let retried: Promise<void> | undefined;
    await act(async () => {
      retried = home.result.current.retryFailed('bad');
      await jest.advanceTimersByTimeAsync(0);
    });
    // The row stops saying "Couldn't save" while it is resent.
    expect(home.result.current.items.find((item) => item.idempotencyKey === 'bad')?.state).toBe(
      'waiting'
    );

    await act(async () => {
      release();
      await retried;
    });
    expect(saved.has('bad')).toBe(true);
    expect(saved.has('later')).toBe(true);
    expect(await listQueued('me')).toEqual([]);
  });
});

describe('never twice', () => {
  it('sends once when the timer, the foreground and "Send now" land together', async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    online = true;
    let release = () => undefined as void;
    send.mockImplementationOnce(async (token, body, key) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return answer(token, body, key);
    });
    await wait(RETRY_FIRST_MS);
    await goTo('active');
    let tapped: Promise<void> = Promise.resolve();
    await act(async () => {
      tapped = home.result.current.flush();
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(home.result.current.isSending).toBe(true);
    await act(async () => {
      release();
      await tapped;
    });
    await wait(RETRY_MAX_MS);

    expect(send).toHaveBeenCalledTimes(1);
    expect(saved.size).toBe(1);
    expect(home.result.current.isSending).toBe(false);
  });

  it("leaves a save alone while its own first send is still on its way", async () => {
    await openHome();
    let finish = () => undefined as void;
    const saving = saveOrKeepOnPhone('me', 'k1', async (beforeCreate) => {
      await beforeCreate?.(payload('250'));
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return 'entry';
    });
    await wait(0);
    expect(await listQueued('me')).toHaveLength(1);
    await goTo('active');
    await wait(RETRY_MAX_MS);
    expect(send).not.toHaveBeenCalled();
    finish();
    expect(await saving).toEqual({ kept: false, result: 'entry' });
    expect(await listQueued('me')).toEqual([]);
  });

  it('does not send a save discarded while the ones before it were going', async () => {
    await recordBeforeSend('me', 'k1', payload('1'), 1);
    await recordBeforeSend('me', 'k2', payload('2'), 2);
    send.mockImplementationOnce(async (token, body, key) => {
      await dropAllQueued('me'); // "Log out and discard"
      return answer(token, body, key);
    });
    await flushQueued('me-token', 'me', send);
    expect(sends()).toEqual(['me-token:k1']);
  });
});

describe('an account switch', () => {
  it("never sends one person's saves with another's session", async () => {
    const home = await openHome();
    online = false;
    await saveOffline(home, 'k1');
    online = true;
    await act(async () => signIn('other'));
    await wait(RETRY_MAX_MS * 3);
    expect(send).not.toHaveBeenCalled();
    expect(home.result.current.items).toEqual([]);
    expect(retryTimers()).toBe(0);

    await act(async () => signIn('me'));
    await wait(0);
    expect(sends()).toEqual(['me-token:k1']);
  });

  it('during a try: the rest stay, and the next person gets a flush of their own', async () => {
    await recordBeforeSend('other', 'b1', payload('9'), 1);
    await recordBeforeSend('me', 'a1', payload('1'), 2);
    await recordBeforeSend('me', 'a2', payload('2'), 3);
    let release = () => undefined as void;
    send.mockImplementationOnce(async (token, body, key) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return answer(token, body, key);
    });
    const home = await openHome();
    expect(sends()).toEqual(['me-token:a1']);

    await act(async () => signIn('other'));
    await wait(0);
    expect(send).toHaveBeenCalledTimes(1); // still one at a time
    release();
    await wait(0);

    expect(sends()).toEqual(['me-token:a1', 'other-token:b1']);
    expect((await listQueued('me')).map((item) => item.idempotencyKey)).toEqual(['a2']);
    expect(home.result.current.items).toEqual([]);
    expect(home.result.current.isSending).toBe(false);
  });
});

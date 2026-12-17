import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  MAX_INBOX_ITEMS,
  addReadings,
  clearInbox,
  inboxBatchId,
  countWaiting,
  describeAdded,
  emptyInbox,
  inboxSession,
  joinInboxSession,
  loadInbox,
  saveInbox,
  settleItems,
  showInboxSession,
  subscribeSmsInbox,
} from '@/lib/sms-inbox';
import { SKIP_LABELS, readPastedTexts, readSms } from '@/lib/sms-parse';

const NOW = new Date(2026, 11, 10, 12, 0, 0);
const SWIGGY = 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26 Ref 634512345678';
const RAPIDO = 'Sent Rs.60.00 From HDFC Bank A/C *1234 To RAPIDO On 08/12/26 Ref 634512340000';
const ODD = 'HDFC Bank: A/c XX1234 Rs 4,500 NEFT 10-12-26 Ref 1234567';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('addReadings', () => {
  it('adds transactions and unreadable texts, newest first, and counts the rest', () => {
    const readings = readPastedTexts(`${RAPIDO}\n\n${SWIGGY}\n\n${ODD}\n\n123456 is your OTP`, NOW);
    const { inbox, summary } = addReadings(emptyInbox('u1'), readings, 1);
    expect(inbox.items.map((item) => item.reading?.merchant ?? null)).toEqual([
      'Swiggy',
      'Rapido',
      null,
    ]);
    expect(summary).toEqual({
      added: 2,
      already: 0,
      unreadable: 1,
      skipped: { otp: 1 },
      overflow: 0,
    });
    expect(describeAdded(summary, SKIP_LABELS)).toBe(
      "Added 3 to review · 1 couldn't be read · skipped 1: a one-time code"
    );
  });

  it('never brings back a text already waiting, kept or ignored', () => {
    const first = addReadings(emptyInbox('u1'), [readSms(SWIGGY, NOW), readSms(RAPIDO, NOW)]).inbox;
    const settled = settleItems(first, [first.items[0].hash], 'kept');
    const again = addReadings(settled, [readSms(SWIGGY, NOW), readSms(`  ${RAPIDO}  `, NOW)]);
    expect(again.summary.already).toBe(2);
    expect(again.inbox.items).toHaveLength(1);
  });

  it('stops at the cap', () => {
    const many = Array.from({ length: MAX_INBOX_ITEMS + 2 }, (_, index) =>
      readSms(`Sent Rs.${index + 1}.00 From HDFC Bank A/C *1234 To SHOP${index} On 10/12/26`, NOW)
    );
    const { inbox, summary } = addReadings(emptyInbox('u1'), many);
    expect(inbox.items).toHaveLength(MAX_INBOX_ITEMS);
    expect(summary.overflow).toBe(2);
  });

  it('starts the notice with a capital when only skips are reported', () => {
    const { summary } = addReadings(emptyInbox('u1'), [
      readSms('482913 is your OTP. Do not share it.', NOW),
    ]);
    expect(describeAdded(summary, SKIP_LABELS)).toBe('Skipped 1: a one-time code');
  });

  it('says so when nothing in a paste was a bank text', () => {
    expect(
      describeAdded({ added: 0, already: 0, unreadable: 0, skipped: {}, overflow: 0 }, SKIP_LABELS)
    ).toBe('No bank texts found in that.');
  });
});

describe('storage', () => {
  it('keeps each person apart, tells listeners, and forgets on clear', async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeSmsInbox(listener);
    const { inbox } = addReadings(emptyInbox('u1'), [readSms(SWIGGY, NOW)]);
    expect(await saveInbox(inbox)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(await countWaiting('u1')).toBe(1);
    expect(await countWaiting('u2')).toBe(0);
    await clearInbox('u1');
    expect(await countWaiting('u1')).toBe(0);
    unsubscribe();
  });

  it('a clear starts a new save generation, so a text kept again is a new save', async () => {
    const { inbox } = addReadings(emptyInbox('u1'), [readSms(SWIGGY, NOW)]);
    await saveInbox(settleItems(inbox, [inbox.items[0].hash], 'kept'));
    expect(inboxBatchId(await loadInbox('u1'))).toBe('smsinbox');

    const cleared = await clearInbox('u1');
    expect(cleared).toMatchObject({ items: [], done: {}, generation: 1 });
    expect(inboxBatchId(await loadInbox('u1'))).toBe('smsinbox-g1');
    // Forgotten: the same text can be added again.
    expect(addReadings(await loadInbox('u1'), [readSms(SWIGGY, NOW)]).inbox.items).toHaveLength(1);
    expect((await clearInbox('u1')).generation).toBe(2);
  });

  it('forgets kept texts after six months', async () => {
    const start = Date.now();
    const { inbox } = addReadings(emptyInbox('u1'), [readSms(SWIGGY, NOW)]);
    await saveInbox(settleItems(inbox, [inbox.items[0].hash], 'kept', start));
    expect(Object.keys((await loadInbox('u1', start + 1000)).done)).toHaveLength(1);
    expect(
      Object.keys((await loadInbox('u1', start + 181 * 24 * 60 * 60 * 1000)).done)
    ).toHaveLength(0);
  });
});

describe('inboxSession', () => {
  it('is one inbox in memory per person while any screen shows it', async () => {
    await saveInbox(addReadings(emptyInbox('u1'), readPastedTexts(SWIGGY, NOW)).inbox);
    const first = inboxSession('u1');
    const seen: number[] = [];
    const leaveFirst = joinInboxSession('u1', first, (inbox) => seen.push(inbox.items.length));
    await first.ready;
    expect(first.inbox.current?.items).toHaveLength(1);

    const second = inboxSession('u1');
    expect(second).toBe(first);
    const leaveSecond = joinInboxSession('u1', second, () => undefined);
    showInboxSession(second, emptyInbox('u1'));
    // The first screen hears the second's change and holds no copy of its own.
    expect(seen).toEqual([0]);
    expect(first.inbox.current?.items).toHaveLength(0);
    expect(inboxSession('u2')).not.toBe(first);

    leaveSecond();
    expect(inboxSession('u1')).toBe(first);
    leaveFirst();
    // The last screen gone, the next one reads the phone's copy again.
    expect(inboxSession('u1')).not.toBe(first);
  });

  it('signed out, each screen has its own empty inbox', async () => {
    const session = inboxSession(null);
    await session.ready;
    expect(session.inbox.current).toBeNull();
    expect(inboxSession(null)).not.toBe(session);
  });
});

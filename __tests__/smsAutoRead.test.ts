import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'fs';
import path from 'path';

import appConfig from '../app.json';
import {
  BACKFILL_DAYS,
  isBankText,
  loadAutoRead,
  readNewBankTexts,
  readPhoneText,
  requestSmsAccess,
  turnOffAutoRead,
  turnOnAutoRead,
  type PhoneText,
} from '@/lib/sms-auto-read';
import {
  TWIN_LABEL,
  addReadings,
  inboxSession,
  joinInboxSession,
  loadInbox,
  saveInbox,
  settleItems,
} from '@/lib/sms-inbox';
import { readSms } from '@/lib/sms-parse';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();
const at = (daysAgo: number, hour = 10) => {
  const date = new Date(NOW - daysAgo * DAY);
  date.setHours(hour, 15, 0, 0);
  return date.getTime();
};

const SWIGGY =
  'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 17/12/26 Ref 634512345678 Not You? Call 18002586161';
const SALARY = 'Rs 85,000.00 credited to A/c XX5678 on 01-Dec-26 by NEFT from ACME PVT LTD. Avl Bal Rs 1,02,345.00 -ICICI Bank';
const NO_DATE = 'Rs 120.00 spent on your SBI Credit Card ending 4321 at UBER INDIA';
const OTP = '482913 is the OTP for your HDFC Bank transaction of Rs 999. Do not share it.';
const PERSONAL = 'Hey, sent Rs 500 to your account for dinner, check UPI';

const texts: PhoneText[] = [
  { sender: 'AX-HDFCBK-S', body: SWIGGY, at: at(2) },
  { sender: 'JD-ICICIB', body: SALARY, at: at(18) },
  { sender: 'VM-SBICRD-T', body: NO_DATE, at: at(1, 21) },
  { sender: 'AX-HDFCBK', body: OTP, at: at(1) },
  // A person's number: native never hands it over; if it did, this drops it.
  { sender: '+919812345678', body: PERSONAL, at: at(1) },
];

const fakeReader = (list: PhoneText[] = texts, allowed = true) => {
  const readBankTexts = jest.fn(async (since: number) => list.filter((text) => text.at > since));
  return { canRead: jest.fn(() => allowed), readBankTexts };
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('isBankText', () => {
  it('takes bank, card and UPI alerts from business senders', () => {
    expect(isBankText('AX-HDFCBK-S', SWIGGY)).toBe(true);
    expect(isBankText('HDFCBK', SWIGGY)).toBe(true);
    expect(isBankText('VM-SBIUPI', 'Rs 60 debited from A/c X1234 via UPI')).toBe(true);
    // Not a bank header, but the text says money moved on an account.
    expect(isBankText('JD-ZOMATO-S', 'Rs 200 refunded to your account for order 123')).toBe(
      true
    );
  });

  it('never takes a person, a promotion or a text without an amount', () => {
    expect(isBankText('+919812345678', PERSONAL)).toBe(false);
    expect(isBankText('9812345678', PERSONAL)).toBe(false);
    expect(isBankText('56161', 'Rs 50 debited from A/c 1234')).toBe(false);
    expect(isBankText('VM-HDFCBK-P', 'Get Rs 5,000 cashback on your card! Apply now')).toBe(false);
    expect(isBankText('AX-HDFCBK', 'Your HDFC Bank statement is ready')).toBe(false);
    expect(isBankText('AD-AIRTEL', 'Your bill of Rs 499 is generated. Pay now')).toBe(false);
  });

  it('matches the native rule word for word', () => {
    const kotlin = fs.readFileSync(
      path.join(
        __dirname,
        '../modules/finnri-sms/android/src/main/java/expo/modules/finnrisms/FinnriSmsModule.kt'
      ),
      'utf8'
    );
    const senders = kotlin
      .match(/FINANCIAL_SENDER =\s*Regex\(\s*([\s\S]*?),\s*RegexOption/)![1]
      .replace(/"\s*\+\s*"/g, '')
      .replace(/"/g, '')
      .trim();
    const source = fs.readFileSync(path.join(__dirname, '../lib/sms-auto-read.ts'), 'utf8');
    expect(source).toContain(`/${senders}/i`);
  });
});

describe('readPhoneText', () => {
  it('dates an alert without a date by the day it came', () => {
    const reading = readPhoneText({ sender: 'VM-SBICRD', body: NO_DATE, at: at(1, 21) });
    expect(reading).toMatchObject({ kind: 'transaction', amount: 120, date: '2026-12-18', time: '21:15' });
  });

  it("reads a date without a year against the day the text came, not today", () => {
    const body = 'Rs 400 debited from A/c XX1234 on 28-Dec to ZOMATO. -Kotak';
    const reading = readPhoneText({ sender: 'AD-KOTAKB', body, at: new Date(2027, 0, 2).getTime() });
    expect(reading).toMatchObject({ kind: 'transaction', date: '2026-12-28' });
  });
});

describe('turnOnAutoRead', () => {
  it('reads the last 30 days into the inbox as drafts, and nothing else', async () => {
    const reader = fakeReader();
    const result = await turnOnAutoRead('u1', { now: NOW, source: reader });
    expect(reader.readBankTexts).toHaveBeenCalledWith(NOW - BACKFILL_DAYS * DAY, 500);
    expect(result).toMatchObject({ status: 'read', summary: { added: 3, skipped: { otp: 1 } } });
    const inbox = await loadInbox('u1');
    expect(inbox.items.map((item) => item.reading?.merchant)).toEqual(['Uber', 'Swiggy', 'Acme']);
    expect(inbox.items.every((item) => item.origin === 'auto')).toBe(true);
    // The OTP and the person's text are nowhere on disk.
    const stored = JSON.stringify(await AsyncStorage.getItem('finnri.smsInbox.v1.u1'));
    expect(stored).not.toContain('482913');
    expect(stored).not.toContain('dinner');
    expect(await loadAutoRead('u1')).toEqual({ on: true, readUpTo: at(1, 21), lastReadAt: NOW });
  });

  it('never shows a text already pasted, kept or ignored again', async () => {
    const pasted = addReadings(await loadInbox('u1'), [readSms(SWIGGY), readSms(SALARY)]).inbox;
    await saveInbox(settleItems(pasted, [pasted.items[1].hash], 'ignored'));
    const result = await turnOnAutoRead('u1', { now: NOW, source: fakeReader() });
    expect(result).toMatchObject({ summary: { added: 1, already: 2 } });
    const inbox = await loadInbox('u1');
    expect(inbox.items).toHaveLength(2);
    // The pasted one keeps being a pasted one.
    expect(inbox.items.find((item) => item.reading?.merchant === 'Swiggy')?.origin).toBeUndefined();
  });

  it('marks a second text for the same payment instead of drafting it twice', async () => {
    const upi = 'Rs 250.00 debited from A/c XX1234 on 17-12-26 to VPA swiggy@icici UPI Ref 634599999999 -HDFC Bank';
    await turnOnAutoRead('u1', {
      now: NOW,
      source: fakeReader([
        { sender: 'AX-HDFCBK', body: SWIGGY, at: at(2) },
        { sender: 'AX-HDFCBK', body: upi, at: at(2, 11) },
      ]),
    });
    const inbox = await loadInbox('u1');
    // The later one is marked; it stays, and Keep all leaves it alone.
    expect(inbox.items.map((item) => [item.text === upi, item.duplicate ?? null])).toEqual([
      [false, null],
      [true, TWIN_LABEL],
    ]);
  });
});

describe('readNewBankTexts', () => {
  it('does nothing until the person turns it on', async () => {
    const reader = fakeReader();
    await expect(readNewBankTexts('u1', { now: NOW, source: reader })).resolves.toEqual({
      status: 'off',
    });
    await expect(readNewBankTexts('u1', { now: NOW, source: null })).resolves.toEqual({
      status: 'off',
    });
    expect(reader.readBankTexts).not.toHaveBeenCalled();
  });

  it('reads only what came since the last read, and not twice in a row', async () => {
    const reader = fakeReader();
    await turnOnAutoRead('u1', { now: NOW, source: reader });
    await expect(readNewBankTexts('u1', { now: NOW + 1000, source: reader })).resolves.toEqual({
      status: 'busy',
    });
    const later = { sender: 'AX-HDFCBK', body: SWIGGY.replace('250.00', '90.00'), at: NOW + 60_000 };
    reader.readBankTexts.mockResolvedValueOnce([later]);
    const result = await readNewBankTexts('u1', { now: NOW + 120_000, source: reader });
    expect(reader.readBankTexts).toHaveBeenLastCalledWith(at(1, 21), 500);
    expect(result).toMatchObject({ status: 'read', summary: { added: 1 } });
    expect((await loadInbox('u1')).items).toHaveLength(4);
  });

  it('shows new rows on an inbox screen that is open', async () => {
    await turnOnAutoRead('u1', { now: NOW, source: fakeReader([]) });
    const session = inboxSession('u1');
    const seen: number[] = [];
    const leave = joinInboxSession('u1', session, (inbox) => seen.push(inbox.items.length));
    await session.ready;
    await readNewBankTexts('u1', { now: NOW + DAY, force: true, source: fakeReader() });
    expect(seen).toEqual([3]);
    expect(session.inbox.current?.items).toHaveLength(3);
    leave();
  });

  it('turns itself off, drafts and all, when Android takes the permission away', async () => {
    await turnOnAutoRead('u1', { now: NOW, source: fakeReader() });
    const pasted = addReadings(await loadInbox('u1'), [readSms(PERSONAL.replace('Hey, sent', 'Sent'))]);
    await saveInbox(pasted.inbox);
    const before = (await loadInbox('u1')).items.length;
    const result = await readNewBankTexts('u1', {
      now: NOW + DAY,
      force: true,
      source: fakeReader(texts, false),
    });
    expect(result).toEqual({ status: 'lost_permission' });
    expect((await loadAutoRead('u1')).on).toBe(false);
    const after = await loadInbox('u1');
    expect(after.items.length).toBe(before - 3);
    expect(after.items.every((item) => item.origin !== 'auto')).toBe(true);
  });
});

describe('turnOffAutoRead', () => {
  it('deletes the unreviewed texts it read, but not pasted ones or a save in doubt', async () => {
    await turnOnAutoRead('u1', { now: NOW, source: fakeReader() });
    const current = await loadInbox('u1');
    const inDoubt = current.items[0].hash;
    const pasted = addReadings(current, [readSms('Rs 75 debited from A/c XX1111 to CHAI POINT on 18-12-26')]).inbox;
    await saveInbox({
      ...pasted,
      unconfirmed: [{ key: inDoubt, rowKeys: [inDoubt] } as never],
    });
    await turnOffAutoRead('u1');
    const after = await loadInbox('u1');
    expect(after.items.map((item) => item.hash)).toEqual(
      expect.arrayContaining([inDoubt])
    );
    expect(after.items).toHaveLength(2);
    expect(after.items.some((item) => item.reading?.merchant === 'Chai Point')).toBe(true);
    expect(await loadAutoRead('u1')).toEqual({ on: false, readUpTo: 0, lastReadAt: 0 });
  });
});

describe('requestSmsAccess', () => {
  it('asks only when not already allowed, and tells a refusal from a block', async () => {
    const request = jest.fn();
    await expect(requestSmsAccess({ check: async () => true, request })).resolves.toBe('granted');
    expect(request).not.toHaveBeenCalled();
    await expect(
      requestSmsAccess({ check: async () => false, request: async () => 'granted' })
    ).resolves.toBe('granted');
    await expect(
      requestSmsAccess({ check: async () => false, request: async () => 'denied' })
    ).resolves.toBe('denied');
    await expect(
      requestSmsAccess({ check: async () => false, request: async () => 'never_ask_again' })
    ).resolves.toBe('blocked');
  });
});

describe('Android permissions', () => {
  const android = (appConfig as { expo: { android: { permissions: string[]; blockedPermissions: string[] } } }).expo.android;

  it('reads SMS and never receives or sends it', () => {
    expect(android.permissions).toContain('android.permission.READ_SMS');
    for (const permission of ['RECEIVE_SMS', 'SEND_SMS', 'RECEIVE_MMS', 'RECEIVE_WAP_PUSH']) {
      expect(android.permissions).not.toContain(`android.permission.${permission}`);
      expect(android.blockedPermissions).toContain(`android.permission.${permission}`);
    }
    const manifest = fs.readFileSync(
      path.join(__dirname, '../modules/finnri-sms/android/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(manifest.match(/uses-permission android:name="([^"]+)"/g)).toEqual([
      'uses-permission android:name="android.permission.READ_SMS"',
    ]);
  });
});

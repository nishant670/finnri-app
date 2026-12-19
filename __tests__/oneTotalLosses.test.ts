/**
 * UX-11: "One total" folds a tray into one transaction, and what belonged to a
 * single row (its split, refund, event, tag, photo or repeat) does not survive
 * the fold. These hold the warning to what the two real merges actually drop.
 */
import type { EntryForm } from '@/components/transactions/TransactionFormModal';
import { mergeBillsIntoOne, type BillItem } from '@/lib/bill-batch';
import { createDefaultEntryForm } from '@/lib/home-capture';
import { oneTotalLossMessage, oneTotalLosses } from '@/lib/one-total-losses';
import type { ParseBatchItem } from '@/lib/parse';
import { mergeDayIntoOne, type DayItem } from '@/lib/voice-batch';

const form = (title: string, amount: string, overrides: Partial<EntryForm> = {}): EntryForm => ({
  ...createDefaultEntryForm(),
  date: '18 November 2026',
  time: '9:00 AM',
  type: 'Expense',
  mode: 'UPI',
  category: 'Food & Drinks',
  title,
  amount,
  ...overrides,
});

const dayItem = (key: string, entry: EntryForm): DayItem => ({
  key,
  included: true,
  status: 'ready',
  draft: {} as ParseBatchItem,
  form: entry,
  aiReview: null,
  slot: null,
  carried: false,
});

const billItem = (key: string, entry: EntryForm): BillItem => ({
  key,
  uri: `/uploads/${key}.jpg`,
  included: true,
  status: 'read',
  form: entry,
});

const split = {
  splitEnabled: true,
  splitParticipants: [{ friendId: 7, name: 'Meera', share: '450' }] as unknown as EntryForm['splitParticipants'],
};

const lossesOfDay = (forms: EntryForm[]) =>
  oneTotalLosses(forms, mergeDayIntoOne(forms.map((entry, index) => dayItem(`d${index}`, entry))));

const lossesOfBills = (forms: EntryForm[]) =>
  oneTotalLosses(forms, mergeBillsIntoOne(forms.map((entry, index) => billItem(`b${index}`, entry))));

describe('what One total leaves behind (UX-11)', () => {
  it('finds nothing to warn about on plain rows', () => {
    const forms = [form('Chai', '30'), form('Auto', '70')];
    expect(lossesOfDay(forms)).toEqual([]);
    expect(oneTotalLossMessage(lossesOfDay(forms))).toBeNull();
    expect(oneTotalLosses(forms, null)).toEqual([]);
  });

  it('does not count the default "General" tag every row starts with', () => {
    expect(lossesOfDay([form('Chai', '30', { tag: 'General' }), form('Auto', '70', { tag: '' })])).toEqual([]);
  });

  it('names every detail the day total drops, and the rows that lose it', () => {
    const forms = [
      form('Dinner', '900', split),
      form('Cab', '200', { eventId: 4, tag: 'Lending' }),
      form('Hotel', '4000', { eventId: 4, refundableAmount: '1,000' }),
      form('Netflix', '649', { subscriptionEnabled: true }),
      form('Snacks', '120', { attachment: '/uploads/snacks.jpg' }),
    ];
    expect(lossesOfDay(forms)).toEqual([
      { kind: 'split', rows: ['Dinner'] },
      { kind: 'refund', rows: ['Hotel'] },
      { kind: 'event', rows: ['Cab', 'Hotel'] },
      { kind: 'tag', rows: ['Cab'] },
      { kind: 'photo', rows: ['Snacks'] },
      { kind: 'repeat', rows: ['Netflix'] },
    ]);
  });

  it('counts the bill photos the total cannot hold, but not the one it keeps', () => {
    const forms = [
      form('DMart', '2100', { attachment: '/uploads/dmart.jpg' }),
      form('Apollo', '340', { attachment: '/uploads/apollo.jpg' }),
      form('Cafe', '180', { attachment: '/uploads/cafe.jpg' }),
    ];
    // The bigger bill leads, so its photo is the receipt that stays.
    expect(lossesOfBills(forms)).toEqual([{ kind: 'photo', rows: ['Apollo', 'Cafe'] }]);
  });

  it("keeps the bigger bill's own event, tag and refund out of the warning", () => {
    const forms = [
      form('DMart', '2100', { eventId: 4, tag: 'Savings', refundableAmount: '500' }),
      form('Apollo', '340', { eventId: 4, tag: 'Lending', ...split }),
    ];
    expect(lossesOfBills(forms)).toEqual([
      { kind: 'split', rows: ['Apollo'] },
      { kind: 'tag', rows: ['Apollo'] },
    ]);
  });

  it('says it in one sentence: one row is named, several are counted', () => {
    expect(oneTotalLossMessage([{ kind: 'split', rows: ['Dinner'] }])).toBe(
      "One total won't keep the split on Dinner. Save separately to keep it."
    );
    expect(
      oneTotalLossMessage([
        { kind: 'split', rows: ['Dinner'] },
        { kind: 'event', rows: ['Cab', 'Hotel', 'Lunch'] },
        { kind: 'tag', rows: ['Cab'] },
      ])
    ).toBe(
      "One total won't keep the split on Dinner, the event on 3 expenses and the tag on Cab. Save separately to keep them."
    );
    expect(
      oneTotalLossMessage([{ kind: 'photo', rows: ['Apollo', 'Cafe'] }], { one: 'bill', many: 'bills' })
    ).toBe("One total won't keep the photo on 2 bills. Save separately to keep them.");
    // A row with no name yet is counted, not printed as a blank.
    expect(oneTotalLossMessage([{ kind: 'tag', rows: [''] }])).toBe(
      "One total won't keep the tag on 1 expense. Save separately to keep it."
    );
  });
});

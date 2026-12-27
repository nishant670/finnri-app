/**
 * A tray row on another day says so.
 *
 * 27 Dec 2026 walk: "chai 20, auto 60, groceries 820 yesterday" listed three
 * rows under the header's "Today", each with only a time, and then saved the
 * third on the day before. The save was right; the list did not say it.
 */
import { render, screen } from '@testing-library/react-native';

import { DayTrayRow } from '@/components/batch/DayTrayRow';
import type { ParseBatchItem } from '@/lib/parse';
import { parseDateLabel } from '@/lib/transactions';
import { dayChipLabel, dayItemsFromBatch, rowDayLabel, tileTimeLabel, type DayItem } from '@/lib/voice-batch';

// The shared Reanimated mock has no fades; reduced motion never asks for one.
jest.mock('@/hooks/use-motion', () => ({
  useMotion: () => ({
    reduced: true,
    duration: () => 0,
    exitDuration: () => 0,
    stagger: () => 0,
    reflow: () => undefined,
    rowEntering: () => undefined,
    springTo: (value: number) => value,
  }),
}));

const NOW = new Date(2026, 11, 27, 12, 42);

const draft = (overrides: Partial<ParseBatchItem>): ParseBatchItem => ({
  stage: 'draft',
  type: 'expense',
  title: 'Item',
  time: null,
  amount: 100,
  currency: 'INR',
  mode: 'UPI',
  card_network: null,
  account_hint: null,
  category: 'Food & Drinks',
  merchant: null,
  tag: null,
  note: null,
  date: '2026-12-27',
  source_text: null,
  ...overrides,
});

/** The walk's prompt, as the server reads it: only the third said "yesterday". */
const walkRows = (dates = ['2026-12-27', '2026-12-27', '2026-12-26']) =>
  dayItemsFromBatch(
    {
      source_text: 'chai 20 cash, auto 60 upi, groceries 820 yesterday on sbi card',
      items: [
        draft({ title: 'Chai', amount: 20, mode: 'Cash', date: dates[0] }),
        draft({ title: 'Auto', amount: 60, category: 'Transport', date: dates[1] }),
        draft({ title: 'Groceries', amount: 820, date: dates[2] }),
      ],
    },
    { accounts: [], smartSorting: true, inputSource: 'text', now: NOW }
  );

const labels = (rows: DayItem[]) => rows.map((row) => rowDayLabel(row, rows, NOW));
const noop = () => undefined;

describe('a tray row whose day is not the header day', () => {
  it('is what the walk saw: the header says Today and the third row is dated yesterday', () => {
    const rows = walkRows();
    expect(dayChipLabel(rows, NOW)).toBe('Today');
    expect(parseDateLabel(rows[2].form.date)?.getDate()).toBe(26);
    // Its tile holds a time and nothing else, so the day has to be said elsewhere.
    expect(tileTimeLabel(rows[2].form)).toMatch(/^\d{1,2}:\d{2} (am|pm)$/);
  });

  it('names that row "Yesterday" and leaves the rows on the header day plain', () => {
    expect(labels(walkRows())).toEqual([null, null, 'Yesterday']);
  });

  it('says nothing on any row when every row is on one day', () => {
    expect(labels(walkRows(['2026-12-27', '2026-12-27', '2026-12-27']))).toEqual([null, null, null]);
    expect(labels(walkRows(['2026-12-26', '2026-12-26', '2026-12-26']))).toEqual([null, null, null]);
  });

  it('measures against the day the header shows, so rows on today are named when it shows another day', () => {
    const rows = walkRows(['2026-12-26', '2026-12-27', '2026-12-27']);
    expect(dayChipLabel(rows, NOW)).toBe('Sat 26 Dec');
    expect(labels(rows)).toEqual([null, 'Today', 'Today']);
  });

  it('names an older day by its date', () => {
    expect(labels(walkRows(['2026-12-27', '2026-12-27', '2026-12-20']))[2]).toBe('Sun 20 Dec');
  });

  it('follows the header past rows already saved', () => {
    const rows = walkRows();
    rows[0].status = 'saved';
    rows[1].status = 'saved';
    // The header now reads the third row, so nothing differs from it.
    expect(dayChipLabel(rows, NOW)).toBe('Sat 26 Dec');
    expect(labels(rows)[2]).toBeNull();
  });

  it('follows a date changed in the row form', () => {
    const rows = walkRows();
    rows[2] = { ...rows[2], form: { ...rows[2].form, date: rows[0].form.date } };
    expect(labels(rows)).toEqual([null, null, null]);
  });

  it('shows the day on the row, and reads it out with the row', async () => {
    const rows = walkRows();
    await render(
      <DayTrayRow item={rows[2]} index={2} dayLabel="Yesterday" onToggle={noop} onOpen={noop} onRemove={noop} />
    );
    expect(screen.getByTestId('day-row-day')).toBeTruthy();
    expect(screen.getByText('Yesterday')).toBeTruthy();
    expect(screen.getByLabelText('Groceries, ₹820, Yesterday. Open to check or change.')).toBeTruthy();
  });

  it('draws a row on the header day as before', async () => {
    const rows = walkRows();
    await render(<DayTrayRow item={rows[0]} index={0} onToggle={noop} onOpen={noop} onRemove={noop} />);
    expect(screen.queryByTestId('day-row-day')).toBeNull();
    expect(screen.getByLabelText('Chai, ₹20. Open to check or change.')).toBeTruthy();
  });
});

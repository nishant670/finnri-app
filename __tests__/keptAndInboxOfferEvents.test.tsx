/**
 * HALF-3: "Kept so far" says which line was drawn, once per month and kind.
 * The line moved from Home to the Insights Spent card (cleaner screens, 17 Dec). B7-REST: the first-week card's one offer of
 * the bank SMS inbox.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render } from '@testing-library/react-native';

import { FirstWeekInboxOffer } from '@/components/home/FirstWeekInboxOffer';
import { GlanceCard } from '@/components/insights/InsightsGlance';
import type { DashboardResponse, DashboardSummary } from '@/lib/insights';
import {
  KEPT_LINES_SHOWN_KEEP,
  firstKeptLineShown,
  forgetKeptLinesLoadedForTests,
  keptAnalyticsLabel,
  keptLine,
} from '@/lib/kept';

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (...args: unknown[]) => mockTrack(...args),
}));
const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const summary = (values: Partial<DashboardSummary>) =>
  ({
    total_spent: 0,
    total_income: 0,
    daily_average: 0,
    transaction_count: 5,
    spend_change_comparable: false,
    ...values,
  }) as DashboardSummary;
const dashboard = (values: Partial<DashboardSummary>, start = '2026-12-01') =>
  ({
    summary: summary(values),
    top_categories: [],
    daily_spend: [],
    period: { start, end: '2026-12-15', comparison_label: '' },
  }) as unknown as DashboardResponse;
const midMonth = new Date(2026, 11, 15);
const dayTwo = new Date(2026, 11, 2);

const flush = () => act(async () => undefined);

const keptEvents = () => mockTrack.mock.calls.filter(([name]) => String(name).startsWith('kept_'));

beforeEach(async () => {
  mockTrack.mockClear();
  mockRouter.push.mockClear();
  forgetKeptLinesLoadedForTests();
  await AsyncStorage.clear();
});

describe('kept line events', () => {
  it('labels the line by kind, never by figure', () => {
    const line = (
      values: Partial<DashboardSummary>,
      today = midMonth,
      previous?: DashboardSummary
    ) => keptAnalyticsLabel(keptLine(summary(values), { today, previous }));
    expect(line({ total_income: 60000, total_spent: 35000 })).toBe('kept');
    expect(line({ total_income: 30000, total_spent: 34200 })).toBe('over');
    expect(line({ total_spent: 4000 })).toBe('no_income');
    expect(
      line({ total_spent: 0 }, dayTwo, summary({ total_income: 50000, total_spent: 20000 }))
    ).toBe('closed_month');
  });

  it('is sent once per month and kind, however often the card redraws', async () => {
    const strip = (values: Partial<DashboardSummary>, start?: string) => (
      <GlanceCard
        dashboard={dashboard(values, start)}
        heading="Spent in December so far"
        onOpen={jest.fn()}
        keptSoFar
      />
    );
    const ui = await render(strip({ total_income: 60000, total_spent: 35000 }));
    await ui.rerender(strip({ total_income: 60000, total_spent: 36000 }));
    await flush();
    await ui.unmount();
    // A cold start: the in-memory copy is gone, the phone's record is not.
    forgetKeptLinesLoadedForTests();
    const again = await render(strip({ total_income: 60000, total_spent: 37000 }));
    await flush();
    expect(keptEvents()).toEqual([['kept_line_shown', 'kept']]);

    // Going over is another line; a new month starts again.
    await again.rerender(strip({ total_income: 30000, total_spent: 34200 }));
    await flush();
    await again.rerender(strip({ total_income: 60000, total_spent: 1000 }, '2027-01-01'));
    await flush();
    expect(keptEvents()).toEqual([
      ['kept_line_shown', 'kept'],
      ['kept_line_shown', 'over'],
      ['kept_line_shown', 'kept'],
    ]);
  });

  it('a window that is not the month under way reports nothing', async () => {
    await render(
      <GlanceCard
        dashboard={dashboard({ total_income: 60000, total_spent: 35000 }, '2026-11-01')}
        heading="Spent in November"
        onOpen={jest.fn()}
      />
    );
    await flush();
    expect(keptEvents()).toEqual([]);
  });

  it('no income logged is its own line', async () => {
    await render(
      <GlanceCard
        dashboard={dashboard({ total_spent: 4000 })}
        heading="Spent in December so far"
        onOpen={jest.fn()}
        keptSoFar
      />
    );
    await flush();
    expect(keptEvents()).toEqual([['kept_line_shown', 'no_income']]);
  });

  it('keeps only the last few lines on the phone', async () => {
    for (let index = 0; index <= KEPT_LINES_SHOWN_KEEP; index += 1) {
      expect(await firstKeptLineShown(`month-${index}:kept`)).toBe(true);
    }
    forgetKeptLinesLoadedForTests();
    // The oldest was dropped; the newest is still known.
    expect(await firstKeptLineShown(`month-${KEPT_LINES_SHOWN_KEEP}:kept`)).toBe(false);
    expect(await firstKeptLineShown('month-0:kept')).toBe(true);
    const stored = JSON.parse((await AsyncStorage.getItem('finnri.kept-lines-shown.v1')) ?? '[]');
    expect(stored).toHaveLength(KEPT_LINES_SHOWN_KEEP);
  });

  it('two strips at once report a line once', async () => {
    const results = await Promise.all([
      firstKeptLineShown('2026-12-01:over'),
      firstKeptLineShown('2026-12-01:over'),
    ]);
    expect(results.sort()).toEqual([false, true]);
  });
});

describe('first-week inbox offer', () => {
  const settle = () => act(async () => undefined);

  it('opens the inbox from the first week, once', async () => {
    const ui = await render(<FirstWeekInboxOffer visible />);
    await settle();
    await fireEvent.press(ui.getByLabelText(/Got bank texts\? Paste them in/));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/sms-inbox',
      params: { from: 'first_week' },
    });
    expect(ui.queryByTestId('first-week-inbox-offer')).toBeNull();
    await ui.unmount();

    const later = await render(<FirstWeekInboxOffer visible />);
    await settle();
    expect(later.queryByTestId('first-week-inbox-offer')).toBeNull();
  });

  it('dismissed, it never comes back', async () => {
    const ui = await render(<FirstWeekInboxOffer visible />);
    await settle();
    await fireEvent.press(ui.getByLabelText('Hide this suggestion'));
    expect(ui.queryByTestId('first-week-inbox-offer')).toBeNull();
    expect(mockRouter.push).not.toHaveBeenCalled();
    await ui.unmount();
    const later = await render(<FirstWeekInboxOffer visible />);
    await settle();
    expect(later.queryByTestId('first-week-inbox-offer')).toBeNull();
  });

  it('shows only beside the first-week card', async () => {
    const ui = await render(<FirstWeekInboxOffer visible={false} />);
    await settle();
    expect(ui.queryByTestId('first-week-inbox-offer')).toBeNull();
    await ui.rerender(<FirstWeekInboxOffer visible />);
    await settle();
    expect(ui.getByTestId('first-week-inbox-offer')).toBeTruthy();
  });
});

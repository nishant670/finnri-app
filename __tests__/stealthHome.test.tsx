import { act, fireEvent, render } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { AutopayReviewCard } from '@/components/home/AutopayReviewCard';
import { GoalStrip } from '@/components/home/GoalStrip';
import { HomeRecentActivity } from '@/components/home/HomeRecentActivity';
import { MonthStrip } from '@/components/home/MonthStrip';
import { OfflineQueueCard } from '@/components/home/OfflineQueueCard';
import { OwedToYouRow } from '@/components/home/OwedToYouRow';
import { readGoal, useGoals, type Goal } from '@/lib/goals';
import type { DashboardResponse } from '@/lib/insights';
import {
  formatMoneyOrMask,
  MASKED_AMOUNT,
  maskAmountsInText,
} from '@/lib/money';
import type { QueuedSave } from '@/lib/offline-queue';
import type { SubscriptionOccurrence } from '@/lib/subscriptions';
import type { Transaction } from '@/types/transaction';

/**
 * Stealth mode ("Hide amounts on Home", device bug 15 Dec): it masked the
 * Recent activity rows and left the month hero ("December so far ₹2,725"), its
 * category line and "Friends owe you ₹15,550" in plain view. Every figure on
 * Home now goes through the one mask, on screen and in screen-reader labels.
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: jest.fn(),
  router: { push: jest.fn() },
}));
jest.mock('@/hooks/use-set-aside', () => ({
  useSetAside: () => ({ open: jest.fn(), modal: null }),
}));

/** Every string a sighted or a screen-reader user could get out of the tree. */
const readable = (json: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] => {
  if (!json) return [];
  if (Array.isArray(json)) return json.flatMap(readable);
  const out: string[] = [];
  const label = json.props?.accessibilityLabel;
  if (typeof label === 'string') out.push(label);
  for (const child of json.children ?? []) {
    if (typeof child === 'string') out.push(child);
    else out.push(...readable(child));
  }
  return out;
};

/** The tree's text joined up, so a figure split over nested Text still matches. */
const allText = (json: ReactTestRendererJSON | ReactTestRendererJSON[] | null) =>
  readable(json).join(' | ');

/** A rupee sign followed by a digit: a figure someone can read. */
const FIGURE = /₹\d/;

const december: DashboardResponse = {
  summary: {
    total_spent: 2725,
    total_income: 60000,
    total_earned: 60000,
    total_invested: 5000,
    transaction_count: 4,
    spend_change: 12,
    spend_change_comparable: true,
  },
  top_categories: [{ category: 'Misc', amount: 2500 }],
  period: { start: '2026-12-01', end: '2026-12-15', comparison_label: 'Dec 1–15 vs Nov 1–15' },
} as unknown as DashboardResponse;

const midMonth = new Date(2026, 11, 15);

const goal: Goal = readGoal({
  id: 1,
  name: 'Goa',
  emoji: '🏖️',
  kind: 'trip',
  target_amount: 300000,
  target_date: '2027-12-31',
  status: 'active',
  pinned: true,
  progress: {
    saved: 42000,
    percent: 14,
    month: '2026-12',
    month_needed: 25000,
    month_set_aside: 8000,
    months_left: 13,
    state: 'on_track',
  },
} as Record<string, unknown>);

const tx = (id: string, amount: number): Transaction =>
  ({
    id,
    name: `Item ${id}`,
    category: 'Food & Drinks',
    amount: -amount,
    icon: 'food',
    section: 'Today',
    entryType: 'expense',
    mode: 'UPI',
    dateLabel: '15 December 2026',
    rawDate: '2026-12-15',
  }) as Transaction;

const autopay: SubscriptionOccurrence = {
  id: 1,
  subscription_id: 1,
  entry_id: 101,
  due_date: '2026-12-04',
  status: 'pending',
  entry: { id: 101, title: 'Car loan EMI', type: 'expense', amount: 13776, date: '2026-12-04', account: { id: 1, name: 'SBI Bank' } },
} as SubscriptionOccurrence;

const queued = (key: string, amount: number, state: QueuedSave['state']): QueuedSave =>
  ({
    idempotencyKey: key,
    state,
    payload: { amount: String(amount), title: `Save ${key}` },
  }) as unknown as QueuedSave;

describe('formatMoneyOrMask', () => {
  it('formats when shown and masks with the same sign rules when hidden', () => {
    expect(formatMoneyOrMask(2725, false)).toBe('₹2,725');
    expect(formatMoneyOrMask(2725, true)).toBe(MASKED_AMOUNT);
    expect(formatMoneyOrMask(-13776, true, { sign: 'always' })).toBe(`−${MASKED_AMOUNT}`);
    expect(formatMoneyOrMask(500, true, { sign: 'always' })).toBe(`+${MASKED_AMOUNT}`);
    expect(formatMoneyOrMask(-500, true, { sign: 'never' })).toBe(MASKED_AMOUNT);
  });
});

describe('maskAmountsInText', () => {
  it('masks every figure in a toast and keeps the words', () => {
    expect(maskAmountsInText('3 bills saved · ₹1,240')).toBe(`3 bills saved · ${MASKED_AMOUNT}`);
    expect(maskAmountsInText('2 saved · ₹42.50 out, ₹1.2L in')).toBe(
      `2 saved · ${MASKED_AMOUNT} out, ${MASKED_AMOUNT} in`
    );
    expect(maskAmountsInText('Netflix confirmed')).toBe('Netflix confirmed');
    expect(maskAmountsInText('3 bills saved · ₹1,240', false)).toBe('3 bills saved · ₹1,240');
  });
});

describe('MonthStrip in stealth mode', () => {
  const renderStrip = (hideAmounts: boolean) =>
    render(
      <MonthStrip
        dashboard={december}
        loading={false}
        onPress={jest.fn()}
        hideAmounts={hideAmounts}
        today={midMonth}
      />
    );

  it('shows the hero, kept and category figures when off', async () => {
    const text = allText((await renderStrip(false)).toJSON());
    expect(text).toContain('₹2,725');
    expect(text).toContain('Misc ₹2,500');
    expect(text).toContain('₹57,275');
    expect(text).toContain('Spent ₹2,725');
  });

  it('masks every figure, on screen and in the label, when on', async () => {
    const screen = await renderStrip(true);
    const text = allText(screen.toJSON());
    expect(text).not.toMatch(FIGURE);
    for (const figure of ['2,725', '2,500', '57,275', '5,000']) expect(text).not.toContain(figure);
    // The hero itself is the mask, same size, so the strip keeps its height.
    expect(screen.getAllByText(MASKED_AMOUNT).length).toBeGreaterThan(0);
    expect(text).toContain(`Misc ${MASKED_AMOUNT}`);
    expect(text).toContain('Spent amount hidden.');
    // Percentages stay: they need the hidden figure to become rupees again.
    expect(text).toContain('12% more');
  });
});

describe('OwedToYouRow in stealth mode', () => {
  it('shows the figure when off', async () => {
    const text = allText((await render(<OwedToYouRow amount={15550} onPress={jest.fn()} />)).toJSON());
    expect(text).toContain('₹15,550');
  });

  it('keeps the row and masks the figure when on', async () => {
    const screen = await render(<OwedToYouRow amount={15550} onPress={jest.fn()} hideAmount />);
    const text = allText(screen.toJSON());
    expect(screen.getByTestId('home-owed-to-you')).toBeTruthy();
    expect(text).not.toMatch(FIGURE);
    expect(text).not.toContain('15,550');
    expect(text).toContain(MASKED_AMOUNT);
    expect(screen.getByLabelText('Friends owe you amount hidden. Open Splits to remind them.')).toBeTruthy();
  });
});

describe('GoalStrip in stealth mode', () => {
  afterEach(() => act(() => useGoals.setState({ goals: [], loadedFor: null, loadedAt: 0 })));

  it('shows and hides the month line', async () => {
    useGoals.setState({ goals: [goal] });
    expect(allText((await render(<GoalStrip />)).toJSON())).toContain('₹8,000 of ₹25,000');
    const hidden = allText((await render(<GoalStrip hideAmounts />)).toJSON());
    expect(hidden).not.toMatch(FIGURE);
    expect(hidden).not.toContain('8,000');
  });
});

describe('HomeRecentActivity in stealth mode', () => {
  const renderFeed = (isStealthMode: boolean) =>
    render(
      <HomeRecentActivity
        isEntriesLoading={false}
        entriesError={null}
        hasTransactions
        transactions={[tx('1', 1250), tx('2', 340)]}
        newTransactionId={null}
        isStealthMode={isStealthMode}
        onRetry={jest.fn()}
      />
    );

  it('shows and masks the rows', async () => {
    expect(allText((await renderFeed(false)).toJSON())).toContain('₹1,250');
    const hidden = allText((await renderFeed(true)).toJSON());
    expect(hidden).not.toMatch(FIGURE);
    expect(hidden).toContain(MASKED_AMOUNT);
  });
});

describe('AutopayReviewCard in stealth mode', () => {
  const handlers = {
    onConfirm: jest.fn().mockResolvedValue(undefined),
    onFix: jest.fn(),
    onOpen: jest.fn(),
    onSeeAll: jest.fn(),
  };

  it('shows the charge when off', async () => {
    const text = allText((await render(<AutopayReviewCard items={[autopay]} {...handlers} />)).toJSON());
    expect(text).toContain('−₹13,776');
  });

  it('masks the charge, in its label too, when on', async () => {
    const screen = await render(<AutopayReviewCard items={[autopay]} {...handlers} hideAmounts />);
    const text = allText(screen.toJSON());
    expect(text).not.toMatch(FIGURE);
    expect(text).not.toContain('13,776');
    expect(screen.getByText(`−${MASKED_AMOUNT}`)).toBeTruthy();
    expect(text).toContain('Car loan EMI, amount hidden');
  });
});

describe('OfflineQueueCard in stealth mode', () => {
  const items = [queued('a', 1250, 'waiting'), queued('b', 640, 'attention'), queued('c', 99, 'failed')];
  const props = {
    items,
    isSending: false,
    onSendNow: jest.fn(),
    onDiscard: jest.fn(),
    onRetry: jest.fn(),
  };

  it('shows and masks what is waiting', async () => {
    const shown = allText((await render(<OfflineQueueCard {...props} />)).toJSON());
    expect(shown).toContain('₹1,250 in 1 save');
    expect(shown).toContain('₹640');
    expect(shown).toContain('₹99');
    const hidden = allText((await render(<OfflineQueueCard {...props} hideAmounts />)).toJSON());
    expect(hidden).not.toMatch(FIGURE);
    expect(hidden).toContain(`${MASKED_AMOUNT} in 1 save`);
  });

  it('offers Try again and Discard on a save parked after server errors (BUG-3)', async () => {
    const onRetry = jest.fn();
    const onDiscard = jest.fn();
    const card = await render(
      <OfflineQueueCard {...props} onRetry={onRetry} onDiscard={onDiscard} />
    );
    expect(allText(card.toJSON())).toContain("Couldn't save");
    await act(async () => {
      fireEvent.press(card.getByLabelText('Try saving Save c again'));
      fireEvent.press(card.getByLabelText('Discard the Save c save'));
    });
    expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'c' }));
    expect(onDiscard).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'c' }));
  });

  it('hides Try again while a send is running', async () => {
    const card = await render(<OfflineQueueCard {...props} isSending />);
    expect(card.queryByLabelText('Try saving Save c again')).toBeNull();
  });
});

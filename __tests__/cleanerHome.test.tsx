/**
 * Cleaner screens, step 1: Home (../docs/declutter/PROPOSAL_2026-12-17.md).
 * The month card is one line and two chips, the prompt cards are one
 * "Needs you" line, and a question's answer opens in Ask Finnri. The quick
 * prompt row and the capture bar are in cleanerHomeCapture.test.tsx.
 */
import { act, fireEvent, render } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { MonthStrip } from '@/components/home/MonthStrip';
import { NeedsYouLine } from '@/components/home/NeedsYouLine';
import { putAskHandoff, takeAskHandoff } from '@/lib/ask-handoff';
import { readGoal, useGoals } from '@/lib/goals';
import type { DashboardResponse, DashboardSummary } from '@/lib/insights';
import { buildNeedsYouItems, needsYouLine } from '@/lib/needs-you';
import type { LedgerAnswer } from '@/lib/parse';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
const allText = (json: ReactTestRendererJSON | ReactTestRendererJSON[] | null) =>
  JSON.stringify(json);

const dashboard = (values: Partial<DashboardSummary> = {}) =>
  ({
    summary: {
      total_spent: 24500,
      total_income: 60000,
      total_earned: 60000,
      total_invested: 5000,
      total_set_aside: 6000,
      transaction_count: 12,
      spend_change: 12,
      spend_change_comparable: true,
      previous_total_spent: 21000,
      ...values,
    },
    top_categories: [{ category: 'Bills', amount: 15840 }],
    period: { start: '2026-12-01', end: '2026-12-17', comparison_label: 'Dec 1–17 vs Nov 1–17' },
  }) as unknown as DashboardResponse;

const goal = readGoal({
  id: 5,
  name: 'Goa trip',
  emoji: '',
  kind: 'trip',
  target_amount: 48000,
  status: 'active',
  pinned: true,
  progress: {
    saved: 6000,
    percent: 12,
    month: '2026-12',
    month_needed: 8000,
    month_set_aside: 6000,
    months_left: 7,
    state: 'on_track',
  },
} as Record<string, unknown>);

afterEach(() => act(() => useGoals.setState({ goals: [], loadedFor: null, loadedAt: 0 })));

describe('Home month card', () => {
  // Visual refresh: the label leads ("Spent in December"), the figure under it.
  it('says "Spent in <Month>" over the figure, and opens Insights', async () => {
    const onPress = jest.fn();
    const screen = await render(<MonthStrip dashboard={dashboard()} loading={false} onPress={onPress} />);
    expect(screen.getByTestId('month-strip-amount').props.children).toBe('₹24,500');
    expect(screen.getByText('Spent in December')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('month-strip'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('no longer carries kept, set aside, the comparison or the top category', async () => {
    const screen = await render(
      <MonthStrip dashboard={dashboard()} loading={false} onPress={jest.fn()} />
    );
    const text = allText(screen.toJSON());
    for (const gone of ['Kept', 'salary', 'set aside', 'invested', 'more', 'than Nov', 'Bills', 'so far']) {
      expect(text).not.toContain(gone);
    }
    expect(screen.queryByTestId('month-strip-change')).toBeNull();
    expect(screen.queryByTestId('month-strip-add-income')).toBeNull();
  });

  it('shows both chips: what friends owe, and the pinned goal', async () => {
    useGoals.setState({ goals: [goal] });
    const onOwedPress = jest.fn();
    const screen = await render(
      <MonthStrip
        dashboard={dashboard()}
        loading={false}
        onPress={jest.fn()}
        owedAmount={3400}
        onOwedPress={onOwedPress}
      />
    );
    expect(screen.getByText('Friends owe ₹3,400')).toBeTruthy();
    expect(screen.getByTestId('home-goal-chip-name').props.children).toBe('Goa trip');
    expect(screen.getByText('goal · 75%')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-owed-chip'));
    expect(onOwedPress).toHaveBeenCalledTimes(1);
  });

  it('shows no chip without a pinned goal or with under ₹100 owed', async () => {
    const screen = await render(
      <MonthStrip dashboard={dashboard()} loading={false} onPress={jest.fn()} owedAmount={99} />
    );
    expect(screen.queryByTestId('home-owed-chip')).toBeNull();
    expect(screen.queryByTestId('home-goal-chip')).toBeNull();
  });

  it('keeps the chips on an empty month and when the figure failed to load', async () => {
    useGoals.setState({ goals: [goal] });
    const empty = await render(
      <MonthStrip
        dashboard={dashboard({ transaction_count: 0, total_spent: 0, total_set_aside: 0 })}
        loading={false}
        onPress={jest.fn()}
        owedAmount={3400}
      />
    );
    expect(empty.getByText(/Nothing logged in December yet/)).toBeTruthy();
    expect(empty.getByTestId('home-owed-chip')).toBeTruthy();
    expect(empty.getByTestId('home-goal-chip')).toBeTruthy();

    const failed = await render(
      <MonthStrip dashboard={null} loading={false} onPress={jest.fn()} owedAmount={3400} />
    );
    expect(failed.queryByTestId('month-strip')).toBeNull();
    expect(failed.getByTestId('home-owed-chip')).toBeTruthy();
  });
});

describe('Needs you: what waits, in order', () => {
  const everything = {
    autopay: [
      { id: 16, name: 'Netflix', amount: '₹649' },
      { id: 17, name: 'Spotify', amount: '₹119' },
    ],
    smsCount: 3,
    firstWeekTitle: 'Your first week',
    guestEntryCount: 10,
    update: { title: 'Finnri 1.9 is ready', phase: 'ready' as const },
    accountTitle: 'Finish HDFC',
    pushOff: true,
    getStarted: { done: 2, total: 4 },
  };

  it('puts the update first, then money already written, and set-up last', () => {
    expect(buildNeedsYouItems(everything).map((item) => item.kind)).toEqual([
      'update',
      'autopay',
      'autopay',
      'sms',
      'first_week',
      'guest',
      'account',
      'push',
      'get_started',
    ]);
  });

  it('keeps a ready or downloaded update ahead of a friend’s EMI, and a downloading one last', () => {
    const emiDue = [{ dueId: 1, label: 'EMI 2 of 6', owner: 'Nishant', amount: '₹5,000', detail: 'Due today' }];
    const kinds = (phase: 'ready' | 'downloading' | 'downloaded') =>
      buildNeedsYouItems({ ...everything, emiDue, update: { title: 'Finnri 1.9', phase } }).map(
        (item) => item.kind
      );
    expect(kinds('ready').slice(0, 3)).toEqual(['update', 'emi_due', 'autopay']);
    expect(kinds('downloaded')[0]).toBe('update');
    // Nothing to tap yet, so it lets the others by.
    expect(kinds('downloading')[0]).toBe('emi_due');
    expect(kinds('downloading').at(-1)).toBe('update');
    expect(kinds('downloading').filter((kind) => kind === 'update')).toHaveLength(1);
  });

  it('names the top item with its one action and counts the rest', () => {
    const line = needsYouLine(buildNeedsYouItems({ ...everything, update: null }));
    expect(line?.top).toMatchObject({ title: 'Netflix ₹649', action: 'Confirm', key: 'autopay:16' });
    expect(line?.detail).toBe('Added by autopay · 7 more need you');
    expect(line?.spoken).toBe('Netflix ₹649. Added by autopay. 7 more need you');
  });

  it('says "1 more needs you", and nothing when it is alone', () => {
    const two = needsYouLine(buildNeedsYouItems({ smsCount: 1, pushOff: true }));
    expect(two?.top.title).toBe('1 bank text to review');
    expect(two?.detail).toBe('Nothing is saved until you keep it · 1 more needs you');
    expect(needsYouLine(buildNeedsYouItems({ pushOff: true }))?.detail).toBe(
      'Get bill reminders on your phone'
    );
  });

  it('is empty when nothing waits', () => {
    expect(
      buildNeedsYouItems({
        autopay: [],
        smsCount: 0,
        guestEntryCount: null,
        getStarted: { done: 4, total: 4 },
      })
    ).toEqual([]);
    expect(needsYouLine([])).toBeNull();
  });

  it('words each kind', () => {
    const titles = (input: Parameters<typeof buildNeedsYouItems>[0]) =>
      buildNeedsYouItems(input).map((item) => [item.title, item.action]);
    expect(titles({ guestEntryCount: 1 })).toEqual([['Save this transaction', 'Sign in']]);
    expect(titles({ guestEntryCount: 10 })).toEqual([['Save these 10 transactions', 'Sign in']]);
    expect(titles({ update: { title: 'Finnri 1.9 is downloaded', phase: 'downloaded' } })).toEqual([
      ['Finnri 1.9 is downloaded', 'Restart'],
    ]);
    // Nothing to tap while it downloads.
    expect(titles({ update: { title: 'Downloading Finnri 1.9', phase: 'downloading' } })).toEqual([
      ['Downloading Finnri 1.9', ''],
    ]);
    expect(titles({ getStarted: { done: 1, total: 4 } })).toEqual([['Finish setting up', 'Next step']]);
  });
});

describe('NeedsYouLine', () => {
  const items = buildNeedsYouItems({
    autopay: [{ id: 16, name: 'Netflix', amount: '₹649' }],
    guestEntryCount: 10,
    pushOff: true,
  });

  it('draws nothing when nothing waits', async () => {
    const screen = await render(<NeedsYouLine items={[]} onOpen={jest.fn()} onAction={jest.fn()} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('shows the top item, its action and how many more', async () => {
    const screen = await render(<NeedsYouLine items={items} onOpen={jest.fn()} onAction={jest.fn()} />);
    expect(screen.getByText('Netflix ₹649')).toBeTruthy();
    expect(screen.getByText('Added by autopay')).toBeTruthy();
    // Its own text, so a long detail is cut short before the count is.
    expect(screen.getByTestId('home-needs-you-more').props.children).toBe(' · 2 more need you');
    expect(screen.getByText('Confirm')).toBeTruthy();
    expect(
      screen.getByLabelText('Needs you. Netflix ₹649. Added by autopay. 2 more need you')
    ).toBeTruthy();
  });

  it('the line opens Notifications; the button does the top item’s step', async () => {
    const onOpen = jest.fn();
    const onAction = jest.fn();
    const screen = await render(<NeedsYouLine items={items} onOpen={onOpen} onAction={onAction} />);
    await fireEvent.press(screen.getByTestId('home-needs-you-open'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('home-needs-you-action'));
    expect(onAction).toHaveBeenCalledWith(items[0]);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('has no button while there is nothing to tap, and none twice while busy', async () => {
    const downloading = buildNeedsYouItems({
      update: { title: 'Downloading Finnri 1.9', phase: 'downloading' },
    });
    const quiet = await render(
      <NeedsYouLine items={downloading} onOpen={jest.fn()} onAction={jest.fn()} />
    );
    expect(quiet.queryByTestId('home-needs-you-action')).toBeNull();

    const onAction = jest.fn();
    const busy = await render(
      <NeedsYouLine items={items} onOpen={jest.fn()} onAction={onAction} busy />
    );
    await fireEvent.press(busy.getByTestId('home-needs-you-action'));
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe('Needs you: review fixes (23 Dec)', () => {
  it('never reads the mask out: a hidden amount is spoken as "amount hidden"', async () => {
    const hidden = buildNeedsYouItems({
      autopay: [{ id: 16, name: 'Netflix', amount: '₹•••', amountSpoken: 'amount hidden' }],
    });
    expect(hidden[0]).toMatchObject({ title: 'Netflix ₹•••', spokenTitle: 'Netflix, amount hidden' });
    const screen = await render(
      <NeedsYouLine items={hidden} onOpen={jest.fn()} onAction={jest.fn()} />
    );
    expect(screen.getByLabelText('Needs you. Netflix, amount hidden. Added by autopay')).toBeTruthy();
    expect(screen.getByLabelText('Confirm: Netflix, amount hidden')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).toContain('Netflix ₹•••');
  });

  it('keeps the drawn title for the voice when the amount shows', () => {
    const shown = buildNeedsYouItems({ autopay: [{ id: 16, name: 'Netflix', amount: '₹649' }] });
    expect(shown[0].spokenTitle).toBeUndefined();
    expect(needsYouLine(shown)?.spoken).toBe('Netflix ₹649. Added by autopay');
  });

  it('offers "Later" on an update that is ready, not once it is downloading or downloaded', () => {
    const later = (phase: 'ready' | 'downloading' | 'downloaded') =>
      buildNeedsYouItems({ update: { title: 'Finnri 1.9', phase } })[0].later ?? null;
    expect([later('ready'), later('downloading'), later('downloaded')]).toEqual(['Later', null, null]);
  });

  it('offers "Later" on account set-up but not on notifications, and only with a handler', async () => {
    const items = buildNeedsYouItems({ accountTitle: 'Finish HDFC', pushOff: true });
    expect(items.map((item) => item.later ?? null)).toEqual(['Later', null]);
    const onLater = jest.fn();
    const onAction = jest.fn();
    const screen = await render(
      <NeedsYouLine items={items} onOpen={jest.fn()} onAction={onAction} onLater={onLater} />
    );
    await fireEvent.press(screen.getByTestId('home-needs-you-later'));
    expect(onLater).toHaveBeenCalledWith(items[0]);
    expect(onAction).not.toHaveBeenCalled();

    const without = await render(
      <NeedsYouLine items={items} onOpen={jest.fn()} onAction={jest.fn()} />
    );
    expect(without.queryByTestId('home-needs-you-later')).toBeNull();
    const push = await render(
      <NeedsYouLine items={items.slice(1)} onOpen={jest.fn()} onAction={jest.fn()} onLater={onLater} />
    );
    expect(push.queryByTestId('home-needs-you-later')).toBeNull();
  });

  it('puts the first week’s bank-texts offer right after the first-week item, and only beside it', () => {
    const items = buildNeedsYouItems({ firstWeekTitle: 'Your first leak', smsOffer: true, pushOff: true });
    expect(items.map((item) => [item.kind, item.title, item.action])).toEqual([
      ['first_week', 'Your first leak', 'See'],
      ['sms_offer', 'Got bank texts? Paste them in', 'Paste'],
      ['push', 'Notifications are off', 'Turn on'],
    ]);
    expect(buildNeedsYouItems({ smsOffer: true })).toEqual([]);
  });
});

describe('An answer on its way to Ask Finnri', () => {
  it('is handed over once, so it is not asked and paid for twice', () => {
    expect(takeAskHandoff()).toBeNull();
    const answer = { text: 'You spent ₹3,170 on food.' } as unknown as LedgerAnswer;
    putAskHandoff({ question: 'how much on food?', answer });
    expect(takeAskHandoff()).toEqual({ question: 'how much on food?', answer });
    expect(takeAskHandoff()).toBeNull();
  });
});

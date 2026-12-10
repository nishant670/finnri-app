import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import PlanPurchaseScreen from '@/app/plan-purchase';
import PlanPurchaseMonthScreen from '@/app/plan-purchase/month';
import PlanPurchasePlanScreen from '@/app/plan-purchase/plan';
import PlanPurchaseRoomScreen from '@/app/plan-purchase/room';
import SubscriptionsScreen from '@/app/subscriptions';
import { GapMeter } from '@/components/afford/GapMeter';
import { LAST_OPTION_BODY } from '@/components/afford/LastOptionCard';
import { MoneyBar } from '@/components/afford/MoneyBar';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { DatePickerProvider } from '@/components/ui/DatePickerProvider';
import { runAffordCheck, useAffordStore } from '@/hooks/use-afford-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import {
  addMonths,
  baselineLine,
  categoryKey,
  commitBudgetSteps,
  cutEvidence,
  cutOptions,
  defaultAffordForm,
  emiCompareLine,
  monthOf,
  monthsBetween,
  budgetStepNote,
  planBudgets,
  readAfford,
  saveUpLine,
  validateAffordForm,
  verdictLabel,
  type AffordEveryday,
} from '@/lib/afford';
import { track } from '@/lib/analytics';
import { haptics } from '@/lib/haptics';
import type { Budget } from '@/lib/budgets';

/** B6 "Can I afford it?": ../docs/afford-check/PLAN_2026-11-27.md, §1–§8. */

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ back: mockBack, push: mockPush, replace: mockReplace }),
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
// The recurring panel stands in as two buttons: the form closed, or saved.
jest.mock('@/components/money/SubscriptionsPanel', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    SubscriptionsPanel: ({ onFormDone }: { onFormDone?: (saved: boolean) => void }) => (
      <>
        <Pressable testID="panel-close" onPress={() => onFormDone?.(false)}>
          <Text>close</Text>
        </Pressable>
        <Pressable testID="panel-save" onPress={() => onFormDone?.(true)}>
          <Text>save</Text>
        </Pressable>
      </>
    ),
  };
});
jest.mock('@/lib/haptics', () => ({
  haptics: { select: jest.fn(), toggle: jest.fn(), saved: jest.fn(), rejected: jest.fn() },
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

const today = new Date();
const thisMonth = monthOf(today);
const nextMonth = addMonths(thisMonth, 1);

const payload = {
  baseline: {
    months: ['2026-09', '2026-10', '2026-11'],
    left_out: [{ month: '2026-08', reason: 'thin' }],
    available: [
      { month: '2026-08', used: false, reason: 'thin' },
      { month: '2026-09', used: true },
    ],
    confidence: 'normal',
    income_source: 'logged',
    meal_card: 0,
    paid_for_others: 0,
  },
  month: {
    income: 180000,
    fixed: 85500,
    emis: 13000,
    investing: 18000,
    everyday: 56000,
    left: 7500,
  },
  need: 43000,
  start: nextMonth,
  verdict: { state: 'short', gap: 35500, spare: 0, first_fit_month: addMonths(nextMonth, 3) },
  timeline: [
    { month: nextMonth, room: 7500, need: 43000, fits: false, ending: [] },
    {
      month: addMonths(nextMonth, 1),
      room: 11500,
      need: 43000,
      fits: false,
      ending: [{ name: 'Phone EMI', amount: 4000 }],
    },
  ],
  ladder: {
    everyday: [
      {
        category: 'Food & Drinks',
        usual: 18000,
        lowest: 12000,
        lowest_month: '2026-11',
        budget: null,
        over_budget: null,
        suggested: 6000,
        one_off: false,
        cut: 0,
      },
      {
        category: 'Shopping',
        usual: 9000,
        lowest: 4000,
        lowest_month: '2026-10',
        budget: 12000,
        over_budget: null,
        suggested: 3600,
        one_off: false,
        cut: 0,
      },
      {
        category: 'Home setup',
        usual: 8000,
        lowest: 0,
        lowest_month: null,
        budget: null,
        over_budget: null,
        suggested: 8000,
        one_off: true,
        cut: 0,
      },
    ],
    subscriptions: [{ subscription_id: 7, name: 'Netflix', amount: 649 }],
    frees_up: [{ name: 'Phone EMI', amount: 4000, last_month: thisMonth }],
    last_option: {
      needed: true,
      later_start_fits: addMonths(nextMonth, 3),
      items: [{ subscription_id: 41, name: 'Index SIP', amount: 5000, kind: 'sip' }],
    },
    fixed: [{ name: 'Rent', amount: 30000 }],
  },
  cash: null,
  save_up: null,
};

type Call = { url: string; init?: RequestInit };
const calls: Call[] = [];
let affordResponse: unknown = payload;
let budgetsResponse: unknown[] = [];
/** The budget write (1-based) that fails with a 500, if any. */
let failBudgetWrite: number | null = null;
let budgetWrites = 0;
let affordStatus = 200;
let affordFields: Record<string, string> = {};

const bodies = () =>
  calls
    .filter((call) => call.url.includes('/v1/plans/afford'))
    .map((call) => JSON.parse(String(call.init?.body)));

beforeEach(() => {
  calls.length = 0;
  affordResponse = payload;
  budgetsResponse = [];
  failBudgetWrite = null;
  budgetWrites = 0;
  affordStatus = 200;
  affordFields = {};
  mockPush.mockClear();
  mockReplace.mockClear();
  mockBack.mockClear();
  mockParams = {};
  (track as jest.Mock).mockClear();
  (haptics.rejected as jest.Mock).mockClear();
  (haptics.saved as jest.Mock).mockClear();
  useAuthStore.setState({ token: 'token' } as never);
  useAffordStore.getState().reset();
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('/v1/plans/afford')) {
      if (affordStatus !== 200) {
        return {
          ok: false,
          status: affordStatus,
          text: async () => JSON.stringify({ error: 'invalid_afford', fields: affordFields }),
        };
      }
      return { ok: true, json: async () => affordResponse };
    }
    if (url.includes('/v1/budgets') && (!init?.method || init.method === 'GET')) {
      return { ok: true, json: async () => budgetsResponse };
    }
    if (url.includes('/v1/budgets')) {
      budgetWrites += 1;
      if (budgetWrites === failBudgetWrite) {
        return { ok: false, status: 500, text: async () => '{"error":"failed_create_budget"}' };
      }
      return { ok: true, json: async () => ({ id: 99, ...JSON.parse(String(init?.body)) }) };
    }
    if (url.includes('/v1/goals')) {
      return {
        ok: true,
        json: async () => ({ id: 5, name: 'MacBook', target_amount: 265000, progress: {} }),
      };
    }
    return { ok: true, json: async () => ({}) };
  }) as unknown as typeof fetch;
});

const row = (overrides: Partial<AffordEveryday> = {}): AffordEveryday => ({
  category: 'Food & Drinks',
  usual: 18000,
  lowest: 12000,
  lowest_month: '2026-11',
  budget: null,
  over_budget: null,
  over_budget_month: null,
  suggested: 6000,
  one_off: false,
  cut: 0,
  ...overrides,
});

const budget = (overrides: Partial<Budget>): Budget => ({
  id: 1,
  user_id: 5,
  name: 'Food',
  period: 'monthly',
  category: 'Food & Drinks',
  limit_amount: '20000.00',
  currency: 'INR',
  alert_threshold_percent: 80,
  active: true,
  created_at: '',
  updated_at: '',
  ...overrides,
});

describe('lib/afford', () => {
  it('reads the answer with every field typed, and defaults what is missing', () => {
    const result = readAfford(payload);
    expect(result.verdict).toEqual({
      state: 'short',
      gap: 35500,
      spare: 0,
      first_fit_month: addMonths(nextMonth, 3),
    });
    expect(result.ladder.everyday[2].one_off).toBe(true);
    expect(result.ladder.last_option.items[0]).toEqual({
      subscription_id: 41,
      name: 'Index SIP',
      amount: 5000,
      kind: 'sip',
    });
    expect(result.baseline.available[1]).toEqual({ month: '2026-09', used: true, reason: null });

    const empty = readAfford({ verdict: { state: 'weird' } });
    expect(empty.verdict.state).toBe('short');
    expect(empty.ladder.everyday).toEqual([]);
    expect(empty.cash).toBeNull();
    expect(empty.save_up).toBeNull();
    expect(empty.ladder.last_option.needed).toBe(false);
  });

  it('reads the fields the API added: set-aside, the month a budget was blown, cash short by', () => {
    const result = readAfford({
      ...payload,
      month: { ...payload.month, set_aside: 3000 },
      ladder: {
        ...payload.ladder,
        everyday: [
          { ...payload.ladder.everyday[0], over_budget: 2400, over_budget_month: '2026-10' },
        ],
      },
      cash: { total: 120000, short_by: 145000, accounts: [] },
      based_on: 'anything',
    });
    expect(result.month.set_aside).toBe(3000);
    expect(result.cash?.short_by).toBe(145000);
    expect(cutEvidence(result.ladder.everyday[0], new Date(2026, 11, 10))).toBe(
      'Over budget by ₹2,400 in Oct'
    );
    // Pay in full is short of cash, not of a month.
    expect(verdictLabel({ state: 'short', gap: 0, spare: 0 }, 'full', 145000)).toBe(
      'Short by ₹1,45,000'
    );
  });

  it('words the verdict, the baseline and the EMI against the price', () => {
    expect(verdictLabel({ state: 'fits', gap: 0, spare: 0 })).toBe('Fits');
    expect(verdictLabel({ state: 'tight', gap: 0, spare: 1200 })).toBe(
      'Fits, with ₹1,200 to spare'
    );
    expect(verdictLabel({ state: 'short', gap: 35500, spare: 0 })).toBe('Short by ₹35,500 a month');
    expect(verdictLabel({ state: 'short', gap: 35500, spare: 0 }, 'full')).toBe('Short by ₹35,500');
    const nov = new Date(2026, 11, 10);
    expect(baselineLine({ months: ['2026-11', '2026-10'], confidence: 'normal' }, nov)).toBe(
      'Based on Oct–Nov · 2 months'
    );
    expect(baselineLine({ months: ['2026-11'], confidence: 'early' }, nov)).toBe(
      'Early estimate · Nov · 1 month'
    );
    expect(emiCompareLine(43000, 6, 265000)).toBe(
      '6 × ₹43,000 = ₹2,58,000 · ₹7,000 less than the price'
    );
    expect(emiCompareLine(46400, 6, 265000)).toBe(
      '6 × ₹46,400 = ₹2,78,400 · ₹13,400 more (interest)'
    );
    expect(monthsBetween('2026-12', '2027-06')).toBe(6);
    expect(saveUpLine({ saveHow: 'by', saveBy: '2027-06', saveMonthly: '' }, 120000, nov)).toBe(
      // This month to June, both counted, as a goal counts them.
      '₹17,143 a month for 7 months'
    );
    expect(saveUpLine({ saveHow: 'monthly', saveBy: '', saveMonthly: '30000' }, 120000, nov)).toBe(
      'You get there in Mar 2027'
    );
  });

  it('offers the suggested cut, −10% and −25%, and only the whole amount for a one-off', () => {
    expect(cutOptions(row()).map((option) => [option.key, option.amount])).toEqual([
      ['suggested', 6000],
      ['ten', 1800],
      ['quarter', 4500],
    ]);
    expect(cutOptions(row({ one_off: true, suggested: 8000, usual: 8000 }))).toEqual([
      { key: 'suggested', label: 'Suggested (−₹8,000)', amount: 8000 },
    ]);
  });

  it('validates screen A per pay mode', () => {
    const form = { ...defaultAffordForm(today), name: '', price: '' };
    expect(validateAffordForm(form, today).errors).toMatchObject({
      name: expect.any(String),
      price: expect.any(String),
      monthly: expect.any(String),
    });
    // Six months is a real default, not a placeholder.
    expect(form.emiMonths).toBe('6');
    expect(validateAffordForm({ ...form, emiMonths: '' }, today).errors.months).toBeTruthy();
    const emi = validateAffordForm(
      { ...form, name: 'MacBook', price: '265000', emiMonthly: '43000', emiMonths: '6' },
      today
    );
    expect(emi.pay).toEqual({ mode: 'emi', monthly: 43000, months: 6, start: nextMonth });
    expect(
      validateAffordForm(
        { ...form, name: 'X', price: '100', emiMonthly: '10', emiMonths: '121' },
        today
      ).errors.months
    ).toBeTruthy();
    expect(
      validateAffordForm({ ...form, name: 'X', price: '1000', mode: 'full' }, today).pay
    ).toEqual({ mode: 'full', start: thisMonth });
    expect(
      validateAffordForm(
        {
          ...form,
          name: 'X',
          price: '1000',
          mode: 'save_up',
          saveHow: 'monthly',
          saveMonthly: '5000',
        },
        today
      ).errors.monthly
    ).toBe('That is more than the price.');
  });
});

describe('plan budgets (Set these budgets)', () => {
  const everyday = [
    row(),
    row({ category: 'Shopping', usual: 9000, suggested: 3600 }),
    row({ category: 'Travel', usual: 6000, suggested: 2000 }),
    row({ category: 'Home setup', usual: 8000, suggested: 8000, one_off: true }),
    row({ category: 'Entertainment', usual: 5000, suggested: 1000 }),
  ];
  const cuts = {
    'Food & Drinks': 6000,
    Shopping: 5000,
    Travel: 2000,
    'Home setup': 8000,
    Entertainment: 1000,
  };
  const budgets = [
    budget({ id: 1, category: 'food & drinks', limit_amount: '20000.00' }),
    budget({
      id: 2,
      name: 'Shopping',
      category: 'Shopping',
      limit_amount: 12000,
      goal_id: 3,
      pledge_amount: 3000,
      pledge_baseline: 15000,
    }),
    budget({ id: 3, name: 'Fun', category: 'Entertainment', limit_amount: 3000 }),
  ];

  it('creates, lowers, never raises, and leaves a pledged budget alone', () => {
    const steps = planBudgets(everyday, cuts, budgets);
    expect(steps.map((step) => [step.category, step.action])).toEqual([
      ['Food & Drinks', 'lower'],
      ['Shopping', 'keep'],
      ['Travel', 'create'],
      ['Home setup', 'one_off'],
      ['Entertainment', 'keep'],
    ]);
    expect(steps[1]).toMatchObject({ pledged: true });
    expect(budgetStepNote(steps[1])).toBe('pledged for a goal, budget ₹12,000 stays');
  });

  it('writes only creates and lowers, and never the pledged budget', async () => {
    const steps = planBudgets(everyday, cuts, budgets);
    const { changed, failed } = await commitBudgetSteps('token', steps);
    expect(changed).toBe(2);
    expect(failed).toBeNull();
    const writes = calls.map((call) => ({
      url: call.url,
      method: call.init?.method,
      body: JSON.parse(String(call.init?.body)),
    }));
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({
      method: 'PUT',
      body: { name: 'Food', category: 'food & drinks', limit_amount: 12000 },
    });
    expect(writes[0].url).toContain('/v1/budgets/1');
    expect(writes.some((write) => write.url.includes('/v1/budgets/2'))).toBe(false);
    expect(writes[1]).toMatchObject({
      method: 'POST',
      body: { name: 'Travel', category: 'Travel', limit_amount: 4000, period: 'monthly' },
    });
  });
});

describe('screen A', () => {
  it('names what is missing, then starts the check with the EMI as typed', async () => {
    const screen = await render(<PlanPurchaseScreen />);
    await fireEvent.press(screen.getByTestId('afford-check'));
    expect(screen.getByText('Enter the price.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('afford-kind-phone'));
    expect(screen.getByTestId('afford-name').props.value).toBe('Phone');
    await fireEvent.changeText(screen.getByTestId('afford-name'), 'MacBook');
    await fireEvent.changeText(screen.getByTestId('afford-price'), '265000');
    expect(screen.getByTestId('afford-price').props.value).toBe('2,65,000');
    await fireEvent.changeText(screen.getByTestId('afford-emi-monthly'), '43000');
    // Months starts at 6, so the EMI-vs-price line is there without typing it.
    expect(screen.getByTestId('afford-emi-months').props.value).toBe('6');
    expect(screen.getByTestId('afford-compare')).toHaveTextContent(
      '6 × ₹43,000 = ₹2,58,000 · ₹7,000 less than the price'
    );
    await fireEvent.press(screen.getByTestId('afford-check'));
    expect(mockPush).toHaveBeenCalledWith('/plan-purchase/month');
    expect(useAffordStore.getState().item).toEqual({
      name: 'MacBook',
      kind: 'phone',
      price: 265000,
    });
    expect(useAffordStore.getState().pay).toEqual({
      mode: 'emi',
      monthly: 43000,
      months: 6,
      start: nextMonth,
    });
  });

  it('pay in full and save up send their own pay', async () => {
    const screen = await render(<PlanPurchaseScreen />);
    await fireEvent.changeText(screen.getByTestId('afford-price'), '60000');
    await fireEvent.press(screen.getByTestId('afford-pay-full'));
    await fireEvent.press(screen.getByTestId('afford-check'));
    expect(useAffordStore.getState().pay).toEqual({ mode: 'full', start: thisMonth });
  });

  it('save up sends its own pay', async () => {
    const screen = await render(<PlanPurchaseScreen />);
    await fireEvent.changeText(screen.getByTestId('afford-price'), '60000');
    await fireEvent.press(screen.getByTestId('afford-pay-save_up'));
    await fireEvent.press(screen.getByTestId('afford-check'));
    expect(useAffordStore.getState().pay).toEqual({ mode: 'save_up', by: addMonths(thisMonth, 6) });
  });

  it('posts the request with the phone zone, no cuts and no pauses first', async () => {
    useAffordStore
      .getState()
      .begin(
        { name: 'MacBook', kind: 'laptop', price: 265000 },
        { mode: 'emi', monthly: 43000, months: 6, start: nextMonth }
      );
    runAffordCheck('token');
    await waitFor(() => expect(useAffordStore.getState().result).not.toBeNull());
    const call = calls.find((item) => item.url.includes('/v1/plans/afford'));
    expect(call?.url).toContain('tz=');
    expect(call?.init?.method).toBe('POST');
    expect(bodies()[0]).toEqual({
      item: { name: 'MacBook', kind: 'laptop', price: 265000 },
      pay: { mode: 'emi', monthly: 43000, months: 6, start: nextMonth },
      baseline: { exclude_months: [], include_months: [], income_override: null },
      cuts: [],
      pauses: [],
    });
  });
});

const begin = (
  pay: Parameters<ReturnType<typeof useAffordStore.getState>['begin']>[1] = {
    mode: 'emi',
    monthly: 43000,
    months: 6,
    start: nextMonth,
  }
) => useAffordStore.getState().begin({ name: 'MacBook', kind: 'laptop', price: 265000 }, pay);

const loadResult = async () => {
  runAffordCheck('token');
  await waitFor(() => expect(useAffordStore.getState().result).not.toBeNull());
  calls.length = 0;
};

describe('screen B: the money bar', () => {
  it('draws the verdict from the answer and offers Make room', async () => {
    begin();
    const screen = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(screen.getByTestId('afford-verdict')).toBeTruthy());
    expect(screen.getByTestId('afford-verdict')).toHaveTextContent('Short by ₹35,500 a month');
    expect(screen.getByTestId('money-bar-left')).toHaveTextContent('Left ₹7,500 a month');
    expect(screen.getByTestId('afford-baseline')).toBeTruthy();
    expect(track).toHaveBeenCalledWith('afford_checked', 'short');
    await fireEvent.press(screen.getByTestId('afford-make-room'));
    expect(mockPush).toHaveBeenCalledWith('/plan-purchase/room');
  });

  it('a plan that fits goes straight to the plan', async () => {
    affordResponse = { ...payload, verdict: { state: 'fits', gap: 0, spare: 9000 } };
    begin();
    const screen = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(screen.getByTestId('afford-verdict')).toHaveTextContent('Fits'));
    expect(screen.queryByTestId('afford-make-room')).toBeNull();
    expect(screen.getByTestId('afford-to-plan')).toBeTruthy();
  });

  it('asks for take-home pay when no income is logged, and re-posts with it', async () => {
    affordResponse = { ...payload, baseline: { ...payload.baseline, income_source: 'none' } };
    begin();
    const screen = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(screen.getByTestId('afford-take-home')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('afford-take-home-input'), '90000');
    await fireEvent.press(screen.getByTestId('afford-take-home-apply'));
    await waitFor(() => expect(bodies().length).toBe(2));
    expect(bodies()[1].baseline.income_override).toBe(90000);
  });
});

const renderRoom = () =>
  render(
    <AppDialogProvider>
      <PlanPurchaseRoomScreen />
    </AppDialogProvider>
  );

describe('screen C: make room', () => {
  it('each cut tap re-posts the cuts, folded into one post', async () => {
    begin();
    await loadResult();
    const screen = await renderRoom();
    expect(screen.getByTestId('gap-meter-amount')).toHaveTextContent('₹35,500');
    await fireEvent.press(screen.getByTestId('cut-Food & Drinks-suggested'));
    await fireEvent.press(screen.getByTestId('cut-Shopping-ten'));
    await waitFor(() => expect(bodies().length).toBe(1));
    expect(bodies()[0].cuts).toEqual([
      { category: 'Food & Drinks', amount: 6000 },
      { category: 'Shopping', amount: 900 },
    ]);
    expect(track).toHaveBeenCalledWith('afford_cut_tapped');

    // The same chip again takes the cut back.
    await fireEvent.press(screen.getByTestId('cut-Shopping-ten'));
    await waitFor(() => expect(bodies().length).toBe(2));
    expect(bodies()[1].cuts).toEqual([{ category: 'Food & Drinks', amount: 6000 }]);
  });

  it('dropping a subscription re-posts it as a cut by subscription id', async () => {
    begin();
    await loadResult();
    const screen = await renderRoom();
    await fireEvent.press(screen.getByTestId('cut-Food & Drinks-suggested'));
    await fireEvent.press(screen.getByTestId('drop-7'));
    await waitFor(() => expect(bodies().length).toBe(1));
    expect(bodies()[0].cuts).toEqual([
      { category: 'Food & Drinks', amount: 6000 },
      { subscription_id: 7 },
    ]);
  });

  it('moving the start month re-posts it as start_override', async () => {
    begin();
    await loadResult();
    const screen = await renderRoom();
    const later = addMonths(nextMonth, 3);
    await fireEvent.press(screen.getByTestId(`start-${later}`));
    await waitFor(() => expect(bodies().length).toBe(1));
    expect(bodies()[0].start_override).toBe(later);
    expect(track).toHaveBeenCalledWith('afford_start_moved');
  });

  it('last option: a later start first, then "Show last option", then a pause', async () => {
    begin();
    await loadResult();
    const screen = await renderRoom();
    expect(screen.getByTestId('last-option-later-line')).toBeTruthy();
    expect(screen.queryByTestId('pause-41')).toBeNull();
    expect(screen.getByText(LAST_OPTION_BODY)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('last-option-show'));
    expect(track).toHaveBeenCalledWith('afford_last_option_opened');
    expect(screen.getByTestId('pause-41')).toHaveTextContent('Pause for 6 months');
    await fireEvent.press(screen.getByTestId('pause-41'));
    await waitFor(() => expect(bodies().length).toBe(1));
    expect(bodies()[0].pauses).toEqual([{ subscription_id: 41, months: 6 }]);
  });

  it('last option reads "Not needed" and cannot open while the plan fits', async () => {
    affordResponse = {
      ...payload,
      verdict: { state: 'fits', gap: 0, spare: 5000, first_fit_month: nextMonth },
      ladder: { ...payload.ladder, last_option: { ...payload.ladder.last_option, needed: false } },
    };
    begin();
    await loadResult();
    const screen = await renderRoom();
    expect(screen.getByTestId('last-option-not-needed')).toHaveTextContent(
      /Not needed\. Your investments stay as they are\./
    );
    expect(screen.queryByTestId('last-option-show')).toBeNull();
    expect(screen.getByTestId('gap-meter-amount')).toHaveTextContent('Fits');
  });
});

const renderPlan = () =>
  render(
    <AppDialogProvider>
      <DatePickerProvider>
        <PlanPurchasePlanScreen />
      </DatePickerProvider>
    </AppDialogProvider>
  );

describe('screen D: your plan', () => {
  it('sets the budgets: creates one, lowers one, keeps the one-off out', async () => {
    budgetsResponse = [budget({ id: 1, category: 'Food & Drinks', limit_amount: '20000.00' })];
    begin();
    await loadResult();
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    useAffordStore.getState().setCut('Shopping', 3600);
    useAffordStore.getState().setCut('Home setup', 8000);
    const screen = await renderPlan();
    await waitFor(() =>
      expect(screen.getByTestId('plan-cut-Food & Drinks')).toHaveTextContent(/budget ₹12,000/)
    );
    expect(screen.getByTestId('plan-cut-Home setup')).toHaveTextContent(/one-off, done/);
    expect(screen.getByText('Investments: untouched')).toBeTruthy();
    calls.length = 0;
    await fireEvent.press(screen.getByTestId('afford-set-budgets'));
    await waitFor(() => expect(screen.getAllByText('Budgets set').length).toBeGreaterThan(0));
    const writes = calls.filter(
      (call) => call.init?.method === 'PUT' || call.init?.method === 'POST'
    );
    expect(
      writes.map((call) => [call.init?.method, JSON.parse(String(call.init?.body)).limit_amount])
    ).toEqual([
      ['PUT', 12000],
      ['POST', 5400],
    ]);
    expect(track).toHaveBeenCalledWith('afford_committed', 'emi');
  });

  it('Add the EMI opens the recurring form as a loan, filled in', async () => {
    begin();
    await loadResult();
    const screen = await renderPlan();
    await fireEvent.press(screen.getByTestId('afford-add-emi'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/subscriptions',
      params: expect.objectContaining({
        source: 'afford',
        kind: 'loan',
        name: 'MacBook',
        amount: '43000.00',
        totalEmis: '6',
        nextDueDate: expect.stringMatching(new RegExp(`^${nextMonth}-\\d{2}$`)),
      }),
    });
    // Opening a form saves nothing yet.
    expect(track).not.toHaveBeenCalledWith('afford_committed', expect.anything());
  });

  it('the EMI form comes back to the plan: closed changes nothing, saved marks it added', async () => {
    begin();
    await loadResult();
    mockParams = { source: 'afford' };
    const route = await render(<SubscriptionsScreen />);
    await fireEvent.press(route.getByTestId('panel-close'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(useAffordStore.getState().emiAdded).toBe(false);
    expect(track).not.toHaveBeenCalledWith('afford_committed', expect.anything());

    await fireEvent.press(route.getByTestId('panel-save'));
    expect(mockBack).toHaveBeenCalledTimes(2);
    expect(useAffordStore.getState().emiAdded).toBe(true);
    expect(track).toHaveBeenCalledWith('afford_committed', 'emi');

    const plan = await renderPlan();
    expect(plan.getByTestId('afford-emi-added')).toHaveTextContent('EMI added');
    expect(plan.queryByTestId('afford-add-emi')).toBeNull();
  });

  it('the recurring route opened from elsewhere does not go back on its own', async () => {
    const route = await render(<SubscriptionsScreen />);
    await fireEvent.press(route.getByTestId('panel-save'));
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('a double tap on Set these budgets writes once', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    const screen = await renderPlan();
    await waitFor(() => expect(screen.getByTestId('afford-set-budgets')).toBeTruthy());
    calls.length = 0;
    const button = screen.getByTestId('afford-set-budgets');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await waitFor(() => expect(screen.getAllByText('Budget set').length).toBeGreaterThan(0));
    expect(calls.filter((call) => call.init?.method === 'POST')).toHaveLength(1);
  });

  it('a partial save says some budgets were set, and a retry does only the rest', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    useAffordStore.getState().setCut('Shopping', 3600);
    failBudgetWrite = 2;
    const screen = await renderPlan();
    await waitFor(() => expect(screen.getByTestId('afford-set-budgets')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('afford-set-budgets'));
    await waitFor(() => expect(screen.getByText('Some budgets were set')).toBeTruthy());
    expect(screen.getByText('Try again for the rest.')).toBeTruthy();
    expect(track).toHaveBeenCalledWith('afford_committed', 'emi');
    // Budgets were read again after the writes, so the retry plans against them.
    const reads = calls.filter((call) => call.url.includes('/v1/budgets') && !call.init?.method);
    expect(reads.length).toBeGreaterThanOrEqual(3);
  });

  it('Start a goal opens the goal sheet with the name, the price and the month', async () => {
    const by = addMonths(thisMonth, 6);
    affordResponse = { ...payload, save_up: { monthly: 44200, by, months: 6 } };
    begin({ mode: 'save_up', by });
    await loadResult();
    const screen = await renderPlan();
    expect(screen.queryByTestId('afford-add-emi')).toBeNull();
    await fireEvent.press(screen.getByTestId('afford-start-goal'));
    await waitFor(() => expect(screen.getByTestId('goal-form-name').props.value).toBe('MacBook'));
    expect(screen.getByTestId('goal-form-target').props.value).toBe('265000');
    expect(screen.getByTestId('goal-form-month')).toBeTruthy();
    expect(screen.getByTestId('goal-kind-gadget').props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('a plan with a pause says so in amber, with when investing restarts', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setPause({ subscription_id: 41, months: 6 }, true);
    const screen = await renderPlan();
    expect(screen.getByTestId('afford-plan-paused')).toHaveTextContent(
      /Investing paused for 6 months · back on from/
    );
  });
});

describe('taps and buzzes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('the month screen buzzes for its first answer only, not for answers from Room', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    begin();
    const screen = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(haptics.rejected).toHaveBeenCalledTimes(1));
    affordResponse = { ...payload, verdict: { ...payload.verdict, gap: 12000 } };
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    runAffordCheck('token');
    await waitFor(() => expect(useAffordStore.getState().result?.verdict.gap).toBe(12000));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(haptics.rejected).toHaveBeenCalledTimes(1);
    expect(haptics.saved).not.toHaveBeenCalled();
    screen.unmount();
  });

  it('a double tap on Check my month starts one check', async () => {
    const screen = await render(<PlanPurchaseScreen />);
    await fireEvent.changeText(screen.getByTestId('afford-price'), '60000');
    await fireEvent.changeText(screen.getByTestId('afford-emi-monthly'), '10000');
    const button = screen.getByTestId('afford-check');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('a double tap on Add the EMI opens the form once', async () => {
    begin();
    await loadResult();
    const screen = await renderPlan();
    const button = screen.getByTestId('afford-add-emi');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});

describe('stale planner screens', () => {
  it('a plan screen left lower in the stack never redirects when a new check starts', async () => {
    begin();
    await loadResult();
    const stalePlan = await renderPlan();
    const staleRoom = await renderRoom();
    // A new save-up check starts from screen A on top of them.
    const by = addMonths(thisMonth, 6);
    await act(async () => {
      begin({ mode: 'save_up', by });
    });
    expect(mockReplace).not.toHaveBeenCalled();
    expect(stalePlan.getByText('This check has ended')).toBeTruthy();
    expect(staleRoom.getByText('This check has ended')).toBeTruthy();

    // And the new check's month screen posts the save-up request.
    affordResponse = { ...payload, save_up: { monthly: 44167, by, months: 6 } };
    const month = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(month.getByTestId('afford-verdict')).toBeTruthy());
    expect(bodies()[0].pay).toEqual({ mode: 'save_up', by });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('save up from screen A goes on to the month screen and posts', async () => {
    const screen = await render(<PlanPurchaseScreen />);
    await fireEvent.changeText(screen.getByTestId('afford-name'), 'MacBook');
    await fireEvent.changeText(screen.getByTestId('afford-price'), '265000');
    await fireEvent.press(screen.getByTestId('afford-pay-save_up'));
    expect(screen.getByTestId('afford-compare')).toHaveTextContent('₹37,858 a month for 7 months');
    await fireEvent.press(screen.getByTestId('afford-check'));
    expect(mockPush).toHaveBeenCalledWith('/plan-purchase/month');
    const month = await render(<PlanPurchaseMonthScreen />);
    await waitFor(() => expect(month.getByTestId('afford-verdict')).toBeTruthy());
    expect(bodies()[0]).toMatchObject({
      item: { name: 'MacBook', price: 265000 },
      pay: { mode: 'save_up', by: addMonths(thisMonth, 6) },
    });
  });

  it('a planner screen with no check offers Back, not a redirect', async () => {
    const screen = await render(<PlanPurchaseMonthScreen />);
    expect(screen.getByText('This check has ended')).toBeTruthy();
    await fireEvent.press(screen.getByText('Back'));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(bodies()).toHaveLength(0);
  });
});

describe('fix round: the check stays consistent', () => {
  it('pauses go, and the check re-posts, once the plan no longer needs them', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setPause({ subscription_id: 41, months: 6 }, true);
    affordResponse = {
      ...payload,
      verdict: { state: 'fits', gap: 0, spare: 2000, first_fit_month: nextMonth },
      ladder: { ...payload.ladder, last_option: { ...payload.ladder.last_option, needed: false } },
    };
    runAffordCheck('token');
    await waitFor(() => expect(bodies().length).toBe(2));
    expect(bodies()[0].pauses).toEqual([{ subscription_id: 41, months: 6 }]);
    expect(bodies()[1].pauses).toEqual([]);
    expect(useAffordStore.getState().pauses).toEqual([]);
  });

  it('a pause for something no longer offered is dropped', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setPause({ kind: 'one_off', months: 6 }, true);
    useAffordStore.getState().setPause({ subscription_id: 41, months: 6 }, true);
    runAffordCheck('token');
    await waitFor(() => expect(bodies().length).toBe(2));
    expect(bodies()[1].pauses).toEqual([{ subscription_id: 41, months: 6 }]);
  });

  it('a start month the server refuses is not kept', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setStartOverride(addMonths(nextMonth, 30));
    affordStatus = 422;
    affordFields = { start_override: 'must be within 24 months' };
    runAffordCheck('token');
    await waitFor(() => expect(useAffordStore.getState().error).toBeTruthy());
    expect(useAffordStore.getState().startOverride).toBeNull();
  });

  it('a 422 about something else keeps the start month', async () => {
    begin();
    await loadResult();
    const later = addMonths(nextMonth, 2);
    useAffordStore.getState().setStartOverride(later);
    affordStatus = 422;
    affordFields = { pauses: 'names nothing pausable' };
    runAffordCheck('token');
    await waitFor(() => expect(useAffordStore.getState().error).toBeTruthy());
    expect(useAffordStore.getState().startOverride).toBe(later);
  });

  it('only one no-cuts scale post is out at a time', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    useAffordStore.getState().setStartOverride(addMonths(nextMonth, 2));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const plainCalls: string[] = [];
    const real = global.fetch;
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (url.includes('/v1/plans/afford') && body && body.cuts.length === 0) {
        plainCalls.push(url);
        await gate;
      }
      return (real as unknown as (u: string, i?: RequestInit) => Promise<unknown>)(url, init);
    }) as unknown as typeof fetch;
    runAffordCheck('token');
    await waitFor(() => expect(plainCalls.length).toBe(1));
    useAffordStore.getState().setCut('Shopping', 900);
    runAffordCheck('token');
    await waitFor(() => expect(bodies().filter((body) => body.cuts.length === 2).length).toBe(1));
    expect(plainCalls).toHaveLength(1);
    release();
    await waitFor(() => expect(useAffordStore.getState().firstGap).not.toBeNull());
  });

  it('a new start month rescales the gap meter from a reply with no cuts', async () => {
    begin();
    await loadResult();
    expect(useAffordStore.getState().firstGap).toBe(35500);
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    useAffordStore.getState().setStartOverride(addMonths(nextMonth, 2));
    expect(useAffordStore.getState().firstGap).toBeNull();
    affordResponse = { ...payload, verdict: { ...payload.verdict, gap: 20000 } };
    runAffordCheck('token');
    await waitFor(() => expect(useAffordStore.getState().firstGap).toBe(20000));
    // The scale came from the same request without cuts.
    expect(bodies().some((body) => body.cuts.length === 0 && body.start_override)).toBe(true);
  });

  it('a new check drops a cut post still waiting from the last one', async () => {
    begin();
    await loadResult();
    useAffordStore.getState().setCut('Food & Drinks', 6000);
    runAffordCheck('token', 150);
    begin();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(bodies()).toHaveLength(0);
  });

  it('signing out clears the check', async () => {
    begin();
    await loadResult();
    useAuthStore.getState().clearAuth();
    expect(useAffordStore.getState().item).toBeNull();
    expect(useAffordStore.getState().result).toBeNull();
  });

  it('save up never offers a start at or after its month', async () => {
    const by = addMonths(thisMonth, 3);
    affordResponse = {
      ...payload,
      start: nextMonth,
      verdict: { ...payload.verdict, first_fit_month: addMonths(thisMonth, 5) },
      ladder: {
        ...payload.ladder,
        last_option: { ...payload.ladder.last_option, later_start_fits: addMonths(thisMonth, 5) },
      },
      save_up: { monthly: 90000, by, months: 3 },
    };
    begin({ mode: 'save_up', by });
    await loadResult();
    const screen = await renderRoom();
    expect(screen.getByTestId(`start-${nextMonth}`)).toBeTruthy();
    expect(screen.getByTestId(`start-${addMonths(thisMonth, 2)}`)).toBeTruthy();
    expect(screen.queryByTestId(`start-${by}`)).toBeNull();
    expect(screen.queryByTestId(`start-${addMonths(thisMonth, 5)}`)).toBeNull();
    expect(screen.queryByTestId('last-option-later')).toBeNull();
  });

  it('a custom cut must leave something of the month', async () => {
    begin();
    await loadResult();
    const screen = await renderRoom();
    await fireEvent.press(screen.getByTestId('cut-Shopping-custom'));
    await fireEvent.changeText(screen.getByTestId('cut-Shopping-custom-input'), '9000');
    await fireEvent.press(screen.getByTestId('cut-Shopping-custom-apply'));
    expect(screen.getByTestId('cut-Shopping-custom-error')).toHaveTextContent(
      'Leave at least ₹100 a month for this.'
    );
    expect(useAffordStore.getState().cuts.Shopping).toBeUndefined();
    await fireEvent.changeText(screen.getByTestId('cut-Shopping-custom-input'), '8900');
    await fireEvent.press(screen.getByTestId('cut-Shopping-custom-apply'));
    expect(useAffordStore.getState().cuts.Shopping).toBe(8900);
  });

  it('a budget spelt differently is the same category, not a second budget', () => {
    expect(categoryKey('  Food   &  drinks ')).toBe('food & drinks');
    const steps = planBudgets([row()], { 'Food & Drinks': 6000 }, [
      budget({ id: 4, category: ' food  &  DRINKS', limit_amount: 20000 }),
    ]);
    expect(steps[0]).toMatchObject({ action: 'lower', limit: 12000 });
  });
});

describe('pay in full, short of cash', () => {
  it('the gap meter says the saving plan fits when its gap is 0', async () => {
    const screen = await render(
      <GapMeter
        verdict={{ state: 'short', gap: 0, spare: 0 }}
        firstGap={0}
        mode="full"
        savingMonthly={24000}
      />
    );
    expect(screen.getByTestId('gap-meter-amount')).toHaveTextContent('Saving ₹24,000 a month fits');
  });
});

describe('reduced motion', () => {
  afterEach(() => jest.restoreAllMocks());

  it('draws the bar finished: every figure in place on the first frame', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    const month = readAfford(payload).month;
    const screen = await render(<MoneyBar month={month} need={43000} itemKind="laptop" />);
    expect(screen.getByTestId('money-bar-income')).toHaveTextContent('₹1,80,000');
    expect(screen.getByTestId('money-bar-fixed')).toHaveTextContent('₹85,500');
    expect(screen.getByTestId('money-bar-everyday')).toHaveTextContent('₹56,000');
    // Measured, the purchase is in place with its overflow hanging past the bar.
    await act(async () => {
      await fireEvent(screen.getByTestId('money-bar').children[1] as never, 'layout', {
        nativeEvent: { layout: { width: 300, height: 40, x: 0, y: 0 } },
      });
    });
    expect(screen.getByTestId('money-bar-overflow')).toBeTruthy();
  });

  it('with motion on, the bar counts up from zero instead', async () => {
    const month = readAfford(payload).month;
    const screen = await render(<MoneyBar month={month} need={43000} itemKind="laptop" />);
    expect(screen.getByTestId('money-bar-fixed')).not.toHaveTextContent('₹85,500');
  });

  it('the gap meter shows the answer without a burst', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    const screen = await render(
      <GapMeter verdict={{ state: 'short', gap: 12000, spare: 0 }} firstGap={35500} mode="emi" />
    );
    expect(screen.getByTestId('gap-meter-amount')).toHaveTextContent('₹12,000');
    await screen.rerender(
      <GapMeter verdict={{ state: 'fits', gap: 0, spare: 4000 }} firstGap={35500} mode="emi" />
    );
    expect(screen.getByTestId('gap-meter-amount')).toHaveTextContent('Fits');
  });
});

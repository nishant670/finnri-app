import { render } from '@testing-library/react-native';

import { GoalStrip } from '@/components/home/GoalStrip';
import {
  crossedMilestone,
  describeGoalPlan,
  goalMonthLine,
  monthAmountLeft,
  monthsUntil,
  pinnedGoal,
  readGoal,
  useGoals,
  type Goal,
} from '@/lib/goals';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/hooks/use-set-aside', () => ({
  useSetAside: () => ({ open: jest.fn(), modal: null }),
}));

const goal = (overrides: Partial<Goal> = {}, progress: Partial<Goal['progress']> = {}): Goal =>
  readGoal({
    id: 1,
    name: 'Goa',
    emoji: '🏖️',
    kind: 'trip',
    target_amount: 300000,
    target_date: '2027-12-31',
    status: 'active',
    pinned: true,
    ...overrides,
    progress: {
      saved: 42000,
      percent: 14,
      month: '2026-12',
      month_needed: 25000,
      month_set_aside: 8000,
      months_left: 13,
      state: 'on_track',
      ...progress,
    },
  } as Record<string, unknown>);

describe('goal plan line', () => {
  const today = new Date(2026, 11, 10);

  it('turns a target and a month into a monthly amount, as the server counts months', () => {
    expect(monthsUntil('2027-12', today)).toBe(13);
    expect(
      describeGoalPlan({ target: 300000, saved: 0, targetMonth: '2027-12', monthly: null }, today)
    ).toBe('₹3,00,000 by Dec 2027 = ₹23,077 a month');
  });

  it('turns a monthly amount into a finish month', () => {
    expect(
      describeGoalPlan({ target: 60000, saved: 0, targetMonth: null, monthly: 5000 }, today)
    ).toBe('₹5,000 a month gets you there by Nov 2027');
  });

  it('says nothing until it adds up', () => {
    expect(
      describeGoalPlan({ target: 0, saved: 0, targetMonth: '2027-12', monthly: null }, today)
    ).toBeNull();
    expect(
      describeGoalPlan({ target: 1000, saved: 0, targetMonth: null, monthly: null }, today)
    ).toBeNull();
  });
});

describe('goal progress copy', () => {
  it('reads this month and what is left to set aside', () => {
    expect(goalMonthLine(goal())).toBe('₹8,000 of ₹25,000 this month');
    expect(monthAmountLeft(goal())).toBe(17000);
    expect(goalMonthLine(goal({}, { month_set_aside: 25000 }))).toBe(
      'This month’s ₹25,000 is set aside'
    );
    expect(monthAmountLeft(goal({}, { month_set_aside: 30000 }))).toBe(0);
  });

  it('celebrates the highest milestone crossed, and never on the way down', () => {
    expect(crossedMilestone(20, 30)).toBe(25);
    expect(crossedMilestone(20, 80)).toBe(75);
    expect(crossedMilestone(99, 100)).toBe(100);
    expect(crossedMilestone(60, 40)).toBeNull();
    expect(crossedMilestone(30, 40)).toBeNull();
  });

  it('finds the pinned goal, never an archived one', () => {
    expect(pinnedGoal([goal({ pinned: false }), goal({ id: 2, pinned: true })])?.id).toBe(2);
    expect(pinnedGoal([goal({ status: 'archived' })])).toBeNull();
  });
});

describe('GoalStrip', () => {
  afterEach(() => useGoals.setState({ goals: [], loadedFor: null, loadedAt: 0 }));

  it('shows nothing without a pinned goal', async () => {
    useGoals.setState({ goals: [goal({ pinned: false })] });
    const screen = await render(<GoalStrip />);
    expect(screen.queryByTestId('home-goal-strip')).toBeNull();
  });

  it('shows the pinned goal with this month and Set aside', async () => {
    useGoals.setState({ goals: [goal()] });
    const screen = await render(<GoalStrip />);
    expect(screen.getByText('🏖️ Goa')).toBeTruthy();
    expect(screen.getByText('₹8,000 of ₹25,000 this month')).toBeTruthy();
    expect(screen.getByTestId('home-goal-set-aside')).toBeTruthy();
  });

  it('hides amounts in stealth mode', async () => {
    useGoals.setState({ goals: [goal()] });
    const screen = await render(<GoalStrip hideAmounts />);
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.getByText('On track · 14%')).toBeTruthy();
  });
});

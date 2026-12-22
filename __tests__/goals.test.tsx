import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { GoalChip, goalChipPercent, goalChipSpoken } from '@/components/home/MonthChips';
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

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: jest.fn(),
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

describe('GoalChip (Home month card)', () => {
  afterEach(() => act(() => useGoals.setState({ goals: [], loadedFor: null, loadedAt: 0 })));

  it('shows nothing without a pinned goal', async () => {
    useGoals.setState({ goals: [goal({ pinned: false })] });
    const screen = await render(<GoalChip />);
    expect(screen.queryByTestId('home-goal-chip')).toBeNull();
  });

  it('names the pinned goal as a goal, with this month\u2019s percent', async () => {
    useGoals.setState({ goals: [goal()] });
    const screen = await render(<GoalChip />);
    expect(screen.getByTestId('home-goal-chip-name').props.children).toBe('🏖️ Goa');
    // ₹8,000 of this month's ₹25,000.
    expect(screen.getByText('goal · 32%')).toBeTruthy();
  });

  it('opens the goal, where Set aside is', async () => {
    useGoals.setState({ goals: [goal({ id: 7 })] });
    const screen = await render(<GoalChip />);
    await fireEvent.press(screen.getByTestId('home-goal-chip'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/goals/[id]', params: { id: '7' } });
  });

  it('cuts a long name short and always keeps "goal · N%"', async () => {
    useGoals.setState({
      goals: [goal({ name: 'Down payment for the flat in Whitefield', emoji: '' })],
    });
    const screen = await render(<GoalChip />);
    const name = screen.getByTestId('home-goal-chip-name');
    expect(name.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(name.props.style)).toMatchObject({ flexShrink: 1, minWidth: 0 });
    const suffix = screen.getByText('goal · 32%');
    expect(StyleSheet.flatten(suffix.props.style).flexShrink).toBeUndefined();
  });

  it('counts this month against this month\u2019s target, capped at 100', () => {
    expect(goalChipPercent(goal())).toBe(32);
    expect(goalChipPercent(goal({}, { month_set_aside: 30000 }))).toBe(100);
    expect(goalChipPercent(goal({}, { month_set_aside: 0 }))).toBe(0);
    // No monthly target: how far the whole goal has got.
    expect(goalChipPercent(goal({}, { month_needed: 0, percent: 14 }))).toBe(14);
    expect(goalChipPercent(goal({}, { state: 'done', month_needed: 0 }))).toBe(100);
  });

  it('says what the percent is of: this month\u2019s target, or the whole goal', async () => {
    expect(goalChipSpoken(goal({ name: 'Goa' }))).toBe("Goa goal. 32% of this month's target set aside.");
    expect(goalChipSpoken(goal({ name: 'Goa' }, { month_needed: 0, percent: 14 }))).toBe(
      'Goa goal. 14% of the goal saved.'
    );
    expect(goalChipSpoken(goal({ name: 'Goa' }, { state: 'done', month_needed: 0 }))).toBe(
      'Goa goal. 100%, reached.'
    );
    useGoals.setState({ goals: [goal({ name: 'Goa' }, { month_needed: 0, percent: 14 })] });
    const screen = await render(<GoalChip />);
    expect(screen.getByTestId('home-goal-chip').props.accessibilityLabel).toBe(
      'Goa goal. 14% of the goal saved. Open goal.'
    );
  });
});

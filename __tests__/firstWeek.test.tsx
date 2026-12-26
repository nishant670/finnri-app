import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { FirstWeekCard } from '@/components/home/FirstWeekCard';
import { getStartedSteps } from '@/components/home/GetStartedCard';
import FirstWeekScreen, { leakDestination } from '@/app/first-week';
import { useAuthStore } from '@/hooks/use-auth-store';
import { firstWeekCard, type FirstWeek } from '@/lib/first-week';
import { notificationDestination } from '@/lib/notification-kinds';

/** B3, the first-week ritual: ../docs/first-week/PLAN_2026-12-09.md, W1–W5. */

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    Stack: { Screen: () => null },
    router: {
      back: jest.fn(),
      push: (...args: unknown[]) => mockPush(...args),
      replace: jest.fn(),
      navigate: (...args: unknown[]) => mockNavigate(...args),
    },
    useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/lib/haptics', () => ({ haptics: { select: jest.fn(), light: jest.fn() } }));

const week = (over: Partial<FirstWeek>): FirstWeek => ({
  active: true,
  day: 3,
  step: 'day3',
  entries: 5,
  target: 3,
  leak: { kind: 'category', text: 'Food is 31% of your spending', amount: 2400, category: 'Food' },
  recap: null,
  off: false,
  ...over,
});

describe('Get started on day 1', () => {
  it('leads with "Log 3 entries (n/3)" while the server says day 1', () => {
    const steps = getStartedSteps({
      hasAccount: false,
      hasBudget: false,
      hasLock: false,
      firstWeekLog: { logged: 1, target: 3 },
    });
    expect(steps[0]).toMatchObject({ key: 'log', title: 'Log 3 entries (1/3)', done: false });
    expect(getStartedSteps({ hasAccount: false, hasBudget: false, hasLock: false })[0].key).toBe(
      'accounts'
    );
  });
});

describe('The Home card', () => {
  it('shows the day 3 leak with "Based on what you logged", and the nudge without one', () => {
    expect(firstWeekCard(week({}))).toEqual({
      title: 'Your first leak',
      body: 'Based on what you logged: Food is 31% of your spending.',
    });
    expect(firstWeekCard(week({ leak: null, entries: 2 }))?.title).toBe('Your first leak is almost ready');
    // Logged 3 already, nothing stands out: no card asking for more.
    expect(firstWeekCard(week({ leak: null, entries: 5 }))).toBeNull();
  });

  it('stealth mode keeps figures and names off Home', () => {
    expect(
      firstWeekCard(
        week({ leak: { kind: 'owed', text: 'Rahul owes you ₹1,500', amount: 1500 } }),
        true
      )
    ).toEqual({
      title: 'Your first leak',
      body: 'Based on what you logged. Tap to see it.',
    });
  });

  it('shows nothing on day 1, between steps, or when inactive', () => {
    expect(firstWeekCard(week({ step: 'day1' }))).toBeNull();
    expect(firstWeekCard(week({ step: '' }))).toBeNull();
    expect(firstWeekCard(week({ active: false }))).toBeNull();
    expect(firstWeekCard(null)).toBeNull();
  });

  it('opens the first-week screen', async () => {
    const onPress = jest.fn();
    const screen = await render(<FirstWeekCard week={week({ step: 'day7' })} onPress={onPress} />);
    expect(screen.getByText('Your first week with Finnri')).toBeTruthy();
    fireEvent.press(screen.getByTestId('home-first-week'));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('Pushes open the right place', () => {
  it('day 1 opens Home, days 3 and 7 the first-week screen', () => {
    expect(notificationDestination({ type: 'first_week.day1', action_url: '/' })).toBe('/(tabs)');
    expect(notificationDestination({ type: 'first_week.day3', action_url: '/first-week' })).toBe(
      '/first-week'
    );
    expect(notificationDestination({ type: 'first_week.day7', action_url: '/first-week' })).toBe(
      '/first-week'
    );
  });

  it('each leak opens where it lives', () => {
    expect(leakDestination({ kind: 'owed', text: '', amount: 1 })).toBe('/(tabs)/split');
    expect(leakDestination({ kind: 'subscription', text: '', amount: 1 })).toBe(
      '/recurring-review'
    );
    expect(leakDestination({ kind: 'category', text: '', amount: 1, category: 'Food' })).toEqual({
      pathname: '/category-detail',
      params: { category: 'Food' },
    });
  });
});

describe('The day 7 recap (W3)', () => {
  beforeEach(() => {
    mockPush.mockReset();
    useAuthStore.setState({ token: 't', user: { uuid: 'u', is_guest: true, username: 'N' } });
  });

  const serve = (body: FirstWeek) => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => body }) as unknown as typeof fetch;
  };

  it('shows the week, no kept figure without income, and ends in "Set a goal"', async () => {
    serve(
      week({
        day: 7,
        step: 'day7',
        recap: {
          entries: 18,
          spent: 12400,
          kept: null,
          leak: {
            kind: 'category',
            text: 'Food is 31% of your spending',
            amount: 3800,
            category: 'Food',
          },
          top_category: 'Food',
        },
      })
    );
    const screen = await render(<FirstWeekScreen />);
    await waitFor(() => expect(screen.getByText('Your week')).toBeTruthy());
    expect(screen.getByText('₹12,400')).toBeTruthy();
    expect(screen.getByText('Log your salary to see what you kept.')).toBeTruthy();
    expect(screen.getByText('Food is 31% of your spending.')).toBeTruthy();
    fireEvent.press(screen.getByText('Set a goal'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/money',
      params: { segment: 'goals', add: expect.any(String) },
    });
  });

  it('day 3 without enough logged offers the add form, not a dead end', async () => {
    serve(week({ entries: 1, leak: null }));
    const screen = await render(<FirstWeekScreen />);
    await waitFor(() =>
      expect(screen.getByText('Log 2 more of what you spent to see where your money goes.')).toBeTruthy()
    );
    fireEvent.press(screen.getByText('Log an expense'));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(tabs)',
      params: { compose: 'manual', composeKey: expect.any(String) },
    });
  });

  it('shows kept so far when income was logged', async () => {
    serve(
      week({
        day: 7,
        step: 'day7',
        recap: { entries: 4, spent: 12400, kept: 3100, leak: null, top_category: 'Food' },
      })
    );
    const screen = await render(<FirstWeekScreen />);
    await waitFor(() => expect(screen.getByText('Kept so far')).toBeTruthy());
    expect(screen.getByText('₹3,100')).toBeTruthy();
  });
});

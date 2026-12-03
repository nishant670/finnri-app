import { fireEvent, render } from '@testing-library/react-native';

import { PeriodPicker } from '@/components/insights/PeriodPicker';

/**
 * The custom range used to list only this month and next, so a past range
 * could not be chosen. It now draws the shared calendar in range mode.
 */
describe('Insights custom range', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 11, 3, 10, 0) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const openCustom = async () => {
    const onSelect = jest.fn();
    const screen = await render(
      <PeriodPicker
        visible
        onClose={jest.fn()}
        onSelect={onSelect}
        currentRange={{ start: null, end: null, label: 'This month' }}
      />
    );
    await fireEvent.press(screen.getByText('Custom range'));
    return { screen, onSelect };
  };

  it('reaches a past month and fills the days between the two ends', async () => {
    const { screen } = await openCustom();
    await fireEvent.press(screen.getByTestId('calendar-month-year-toggle'));
    await fireEvent.press(screen.getByTestId('calendar-year-2025'));
    await fireEvent.press(screen.getByTestId('calendar-month-2'));
    expect(screen.getByText('March 2025')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('period-picker-day-5'));
    await fireEvent.press(screen.getByTestId('period-picker-day-20'));

    const state = (day: number) =>
      screen.getByTestId(`period-picker-day-${day}`).props.accessibilityState;
    expect(state(5)).toMatchObject({ selected: true });
    expect(state(20)).toMatchObject({ selected: true });
    expect(state(12)).toMatchObject({ selected: false });
    expect(screen.getByText('Mar 05, 2025')).toBeTruthy();
    expect(screen.getByText('Mar 20, 2025')).toBeTruthy();
  });

  it('stops at next month, as before', async () => {
    const { screen } = await openCustom();
    expect(screen.getByLabelText('Next month').props.accessibilityState).toMatchObject({
      disabled: false,
    });
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(screen.getByText('January 2027')).toBeTruthy();
    expect(screen.getByLabelText('Next month').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

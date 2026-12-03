import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  DatePickerProvider,
  useDatePicker,
  type PickDateOptions,
} from '@/components/ui/DatePickerProvider';

/** Opens the picker the way a form would, and records what it resolves to. */
function Opener({
  options,
  onResult,
}: {
  options: PickDateOptions;
  onResult: (date: Date | null) => void;
}) {
  const { pickDate } = useDatePicker();
  // Not awaited: the press only opens the sheet; the answer comes later.
  return <Text onPress={() => void pickDate(options).then(onResult)}>Open</Text>;
}

const setup = async (options: PickDateOptions) => {
  const onResult = jest.fn();
  const screen = await render(
    <DatePickerProvider>
      <Opener options={options} onResult={onResult} />
    </DatePickerProvider>
  );
  await fireEvent.press(screen.getByText('Open'));
  return { screen, onResult };
};

describe('the one themed date picker', () => {
  it('opens on the month of the date already set, under its title', async () => {
    const { screen } = await setup({ title: 'Due date', value: new Date(2026, 9, 7) });
    expect(screen.getByText('Due date')).toBeTruthy();
    expect(screen.getByText('October 2026')).toBeTruthy();
  });

  it('resolves the chosen day on Done, keeping the time of day', async () => {
    const { screen, onResult } = await setup({ value: new Date(2026, 9, 7, 9, 15) });
    await fireEvent.press(screen.getByTestId('date-picker-day-12'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('date-picker-done'));
    });
    const picked: Date = onResult.mock.calls[0][0];
    expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2026, 9, 12]);
    expect([picked.getHours(), picked.getMinutes()]).toEqual([9, 15]);
  });

  it('resolves null when closed without choosing', async () => {
    const { screen, onResult } = await setup({ value: new Date(2026, 9, 7) });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Close'));
    });
    expect(onResult).toHaveBeenCalledWith(null);
  });

  it('will not offer a day outside the allowed range', async () => {
    const { screen } = await setup({
      value: new Date(2026, 9, 15),
      minimumDate: new Date(2026, 9, 10),
      maximumDate: new Date(2026, 9, 20),
    });
    expect(screen.getByTestId('date-picker-day-9').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByTestId('date-picker-day-10').props.accessibilityState).toMatchObject({
      disabled: false,
    });
    expect(screen.getByTestId('date-picker-day-21').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    // Nothing to turn to either side.
    expect(screen.getByLabelText('Previous month').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByLabelText('Next month').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it('offers Tomorrow instead of Yesterday for a date that must be ahead', async () => {
    const { screen } = await setup({ minimumDate: new Date() });
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.queryByText('Yesterday')).toBeNull();
  });

  it('jumps to another year and month from the month label', async () => {
    const { screen, onResult } = await setup({
      title: 'Started on',
      value: new Date(2026, 11, 2),
      maximumDate: new Date(2026, 11, 2),
    });
    await fireEvent.press(screen.getByTestId('calendar-month-year-toggle'));
    // Nothing past the latest allowed day to page to.
    expect(screen.getByLabelText('Later years').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('calendar-year-2023'));
    expect(screen.getByText('2023')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('calendar-month-2'));
    expect(screen.getByText('March 2023')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('date-picker-day-14'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('date-picker-done'));
    });
    const picked: Date = onResult.mock.calls[0][0];
    expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2023, 2, 14]);
  });

  it('pages the year grid and keeps months outside the range closed', async () => {
    const { screen } = await setup({
      value: new Date(2026, 5, 10),
      minimumDate: new Date(2015, 3, 1),
    });
    await fireEvent.press(screen.getByTestId('calendar-month-year-toggle'));
    expect(screen.getByText('2016 – 2027')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Earlier years'));
    expect(screen.getByText('2004 – 2015')).toBeTruthy();
    expect(screen.getByTestId('calendar-year-2014').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    // Nothing earlier than the minimum's year to page to.
    expect(screen.getByLabelText('Earlier years').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('calendar-year-2015'));
    expect(screen.getByTestId('calendar-month-2').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByTestId('calendar-month-3').props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('opens the year grid on the years ahead for a date that must be ahead', async () => {
    const { screen } = await setup({
      value: new Date(2026, 11, 2),
      minimumDate: new Date(2026, 11, 2),
    });
    await fireEvent.press(screen.getByTestId('calendar-month-year-toggle'));
    expect(screen.getByText('2026 – 2037')).toBeTruthy();
  });

  it('keeps the latest allowed year on the page for a date that cannot be ahead', async () => {
    const { screen } = await setup({
      value: new Date(2026, 11, 2),
      maximumDate: new Date(2026, 11, 2),
    });
    await fireEvent.press(screen.getByTestId('calendar-month-year-toggle'));
    expect(screen.getByText('2015 – 2026')).toBeTruthy();
  });
});

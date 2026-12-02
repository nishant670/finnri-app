import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * Finnri's one month calendar (board R2-Date), in the app's own colours.
 *
 * It began inside the transaction's Date sheet. Every other date in the app
 * still opened the platform dialog (Android's teal header, Material type), so
 * a themed form ended on a stock box. Every date picker now draws this grid:
 * the transaction's Date sheet directly, everything else through
 * `useDatePicker()`.
 *
 * The month on show is the caller's (`month` / `onMonthChange`), so picking
 * "Yesterday" across a month boundary can turn the page with it.
 *
 * Tapping the "December 2026" label jumps instead of paging: a grid of years,
 * then that year's months, then back to the days. A start date three years
 * back was 36 taps on the arrow; it is now three.
 */

export const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** `day` at the time of day `time` already holds. */
export const withDay = (time: Date, day: Date) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());

export const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** The cells of a month: blanks up to the 1st's weekday, then each day. */
export const monthCells = (month: Date): (Date | null)[] => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from(
      { length: days },
      (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1)
    ),
  ];
};

/** Whether `day` falls inside the allowed range (whole days, inclusive). */
export const isDayAllowed = (day: Date, minimumDate?: Date | null, maximumDate?: Date | null) => {
  const time = startOfDay(day).getTime();
  if (minimumDate && time < startOfDay(minimumDate).getTime()) return false;
  if (maximumDate && time > startOfDay(maximumDate).getTime()) return false;
  return true;
};

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Years on one page of the year grid (3 across, 4 down). */
export const YEARS_PER_PAGE = 12;

/**
 * The first year of the page that opens around `year`: it sits near the end,
 * since people mostly go back (a start date, an old bill), with a year ahead.
 * The page then slides to stay inside the allowed range, so a future-only
 * date (a due date) opens on the years ahead, not on ten greyed-out ones.
 * `year` itself always stays on the page.
 */
export const yearPageStart = (
  year: number,
  minimumDate?: Date | null,
  maximumDate?: Date | null
) => {
  let start = year - (YEARS_PER_PAGE - 2);
  if (maximumDate) start = Math.min(start, maximumDate.getFullYear() - (YEARS_PER_PAGE - 1));
  if (minimumDate) start = Math.max(start, minimumDate.getFullYear());
  return Math.min(Math.max(start, year - (YEARS_PER_PAGE - 1)), year);
};

/** Whether any day of `year` (or of `month` in it) falls inside the range. */
export const isPeriodAllowed = (
  year: number,
  month: number | null,
  minimumDate?: Date | null,
  maximumDate?: Date | null
) => {
  const first = new Date(year, month ?? 0, 1);
  const last = month === null ? new Date(year, 11, 31) : new Date(year, month + 1, 0);
  if (minimumDate && last.getTime() < startOfDay(minimumDate).getTime()) return false;
  if (maximumDate && first.getTime() > startOfDay(maximumDate).getTime()) return false;
  return true;
};

type CalendarView = 'days' | 'months' | 'years';

type CalendarMonthProps = {
  /** The chosen day, or null when nothing is chosen yet. */
  value: Date | null;
  onSelect: (day: Date) => void;
  month: Date;
  onMonthChange: (month: Date) => void;
  minimumDate?: Date | null;
  maximumDate?: Date | null;
  /**
   * A range being chosen (Insights' custom period): both ends are drawn as
   * picks and the days between are filled. `value` is ignored when set.
   */
  range?: { start: Date | null; end: Date | null };
  testIDPrefix?: string;
};

export function CalendarMonth({
  value,
  onSelect,
  month,
  onMonthChange,
  minimumDate,
  maximumDate,
  range,
  testIDPrefix = 'date-sheet-day',
}: CalendarMonthProps) {
  const { colors } = useThemeTokens();
  const today = new Date();
  const [view, setView] = useState<CalendarView>('days');
  // The year shown by the month grid, and the first year of the year grid.
  const [pickYear, setPickYear] = useState(month.getFullYear());
  const [pageStart, setPageStart] = useState(() =>
    yearPageStart(month.getFullYear(), minimumDate, maximumDate)
  );

  // Whenever the month on show changes (a quick pick, reopening the sheet on
  // another date), the days are what to show.
  const monthTime = month.getTime();
  useEffect(() => {
    setView('days');
  }, [monthTime]);

  const monthLabel = month.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const previous = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);

  // What the header says and what its arrows do, per view. A month, year or
  // page entirely outside the range is not worth turning to.
  const header =
    view === 'days'
      ? {
          label: monthLabel,
          hint: 'Choose month and year',
          previousLabel: 'Previous month',
          nextLabel: 'Next month',
          canGoBack: !minimumDate || startOfMonth(minimumDate).getTime() <= previous.getTime(),
          canGoForward: !maximumDate || startOfMonth(maximumDate).getTime() >= next.getTime(),
          goBack: () => onMonthChange(previous),
          goForward: () => onMonthChange(next),
          toggle: () => {
            setPageStart(yearPageStart(month.getFullYear(), minimumDate, maximumDate));
            setView('years');
          },
        }
      : view === 'months'
        ? {
            label: String(pickYear),
            hint: 'Choose year',
            previousLabel: 'Previous year',
            nextLabel: 'Next year',
            canGoBack: isPeriodAllowed(pickYear - 1, null, minimumDate, maximumDate),
            canGoForward: isPeriodAllowed(pickYear + 1, null, minimumDate, maximumDate),
            goBack: () => setPickYear(pickYear - 1),
            goForward: () => setPickYear(pickYear + 1),
            toggle: () => {
              setPageStart(yearPageStart(pickYear, minimumDate, maximumDate));
              setView('years');
            },
          }
        : {
            label: `${pageStart} – ${pageStart + YEARS_PER_PAGE - 1}`,
            hint: 'Back to the days',
            previousLabel: 'Earlier years',
            nextLabel: 'Later years',
            canGoBack: !minimumDate || minimumDate.getFullYear() < pageStart,
            canGoForward:
              !maximumDate || maximumDate.getFullYear() > pageStart + YEARS_PER_PAGE - 1,
            goBack: () => setPageStart(pageStart - YEARS_PER_PAGE),
            goForward: () => setPageStart(pageStart + YEARS_PER_PAGE),
            toggle: () => setView('days'),
          };

  const shownYear = month.getFullYear();
  const shownMonth = month.getMonth();

  /** One cell of the year or month grid. */
  const periodCell = ({
    key,
    label,
    testID,
    accessibilityLabel,
    selected,
    current,
    allowed,
    onPress,
  }: {
    key: string | number;
    label: string;
    testID: string;
    accessibilityLabel: string;
    selected: boolean;
    current: boolean;
    allowed: boolean;
    onPress: () => void;
  }) => (
    <Pressable
      key={key}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled: !allowed }}
      disabled={!allowed}
      onPress={onPress}
      style={styles.periodCell}>
      <View
        style={[
          styles.periodPill,
          selected && { backgroundColor: colors.accent },
          !selected && current && { borderWidth: 1, borderColor: colors.borderStrong },
        ]}>
        <ThemedText
          style={[
            styles.dayLabel,
            {
              color: selected ? colors.onAccent : colors.text,
              fontWeight: selected || current ? '700' : '400',
            },
            !allowed && styles.disabled,
          ]}>
          {label}
        </ThemedText>
      </View>
    </Pressable>
  );

  return (
    <View style={[styles.calendar, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.monthRow}>
        <Pressable
          testID="calendar-month-year-toggle"
          accessibilityRole="button"
          accessibilityLabel={`${header.label}. ${header.hint}`}
          onPress={header.toggle}
          hitSlop={8}
          style={styles.monthToggle}>
          <ThemedText style={[styles.monthLabel, { color: colors.text }]}>
            {header.label}
          </ThemedText>
          <MaterialCommunityIcons
            name={view === 'days' ? 'menu-down' : 'menu-up'}
            size={22}
            color={colors.text}
          />
        </Pressable>
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={header.previousLabel}
          accessibilityState={{ disabled: !header.canGoBack }}
          disabled={!header.canGoBack}
          onPress={header.goBack}
          style={[styles.monthButton, !header.canGoBack && styles.disabled]}>
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={header.nextLabel}
          accessibilityState={{ disabled: !header.canGoForward }}
          disabled={!header.canGoForward}
          onPress={header.goForward}
          style={[styles.monthButton, !header.canGoForward && styles.disabled]}>
          <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text} />
        </Pressable>
      </View>

      {view === 'years' ? (
        <View style={styles.periodGrid}>
          {Array.from({ length: YEARS_PER_PAGE }, (_, index) => pageStart + index).map((year) =>
            periodCell({
              key: year,
              label: String(year),
              testID: `calendar-year-${year}`,
              accessibilityLabel: String(year),
              selected: year === shownYear,
              current: year === today.getFullYear(),
              allowed: isPeriodAllowed(year, null, minimumDate, maximumDate),
              onPress: () => {
                setPickYear(year);
                setView('months');
              },
            })
          )}
        </View>
      ) : view === 'months' ? (
        <View style={styles.periodGrid}>
          {MONTHS_SHORT.map((label, index) =>
            periodCell({
              key: label,
              label,
              testID: `calendar-month-${index}`,
              accessibilityLabel: new Date(pickYear, index, 1).toLocaleString('en-US', {
                month: 'long',
                year: 'numeric',
              }),
              selected: pickYear === shownYear && index === shownMonth,
              current: pickYear === today.getFullYear() && index === today.getMonth(),
              allowed: isPeriodAllowed(pickYear, index, minimumDate, maximumDate),
              onPress: () => {
                const chosen = new Date(pickYear, index, 1);
                // Choosing the month already on show changes nothing, so the
                // effect above would not bring the days back.
                if (chosen.getTime() === monthTime) setView('days');
                else onMonthChange(chosen);
              },
            })
          )}
        </View>
      ) : (
        <DaysGrid
          month={month}
          monthLabel={monthLabel}
          value={value}
          range={range}
          today={today}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onSelect={onSelect}
          testIDPrefix={testIDPrefix}
        />
      )}
    </View>
  );
}

function DaysGrid({
  month,
  monthLabel,
  value,
  range,
  today,
  minimumDate,
  maximumDate,
  onSelect,
  testIDPrefix,
}: {
  month: Date;
  monthLabel: string;
  value: Date | null;
  range?: { start: Date | null; end: Date | null };
  today: Date;
  minimumDate?: Date | null;
  maximumDate?: Date | null;
  onSelect: (day: Date) => void;
  testIDPrefix: string;
}) {
  const { colors } = useThemeTokens();
  const rangeStart = range?.start ? startOfDay(range.start).getTime() : null;
  const rangeEnd = range?.end ? startOfDay(range.end).getTime() : null;

  return (
    <>
      <View style={styles.week} importantForAccessibility="no-hide-descendants">
        {WEEKDAYS.map((weekday, index) => (
          <ThemedText key={index} tone="muted" style={styles.weekday}>
            {weekday}
          </ThemedText>
        ))}
      </View>
      <View accessibilityLabel={monthLabel} style={styles.days}>
        {monthCells(month).map((day, index) => {
          if (!day) return <View key={`blank-${index}`} style={styles.cell} />;
          const time = day.getTime();
          const selected = range
            ? time === rangeStart || time === rangeEnd
            : value
              ? sameDay(day, value)
              : false;
          const inRange =
            rangeStart !== null && rangeEnd !== null && time > rangeStart && time < rangeEnd;
          const isToday = sameDay(day, today);
          const allowed = isDayAllowed(day, minimumDate, maximumDate);
          return (
            <Pressable
              key={day.getDate()}
              testID={`${testIDPrefix}-${day.getDate()}`}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: !allowed }}
              accessibilityLabel={`${day.getDate()} ${day.toLocaleString('en-US', { month: 'long' })}${isToday ? ', today' : ''}`}
              disabled={!allowed}
              onPress={() => onSelect(day)}
              style={styles.cell}>
              <View
                style={[
                  styles.dayCircle,
                  selected && { backgroundColor: colors.accent },
                  inRange && { backgroundColor: colors.selectedFill },
                  // Today is ringed when it is not the pick, so "where am I"
                  // reads at a glance in any month.
                  !selected && isToday && { borderWidth: 1, borderColor: colors.borderStrong },
                ]}>
                <ThemedText
                  style={[
                    styles.dayLabel,
                    {
                      color: selected ? colors.onAccent : colors.text,
                      fontWeight: selected || isToday ? '700' : '400',
                    },
                    !allowed && styles.disabled,
                  ]}>
                  {day.getDate()}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  calendar: {
    marginTop: 12,
    paddingTop: 4,
    paddingBottom: 8,
    borderWidth: 1,
    borderRadius: 16,
  },
  monthRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
  },
  monthToggle: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  spacer: {
    flex: 1,
  },
  monthLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  monthButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  week: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  weekday: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  days: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
  },
  cell: {
    width: `${100 / 7}%`,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
    paddingTop: 8,
  },
  periodCell: {
    width: `${100 / 3}%`,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodPill: {
    minWidth: 72,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  disabled: {
    opacity: 0.3,
  },
});

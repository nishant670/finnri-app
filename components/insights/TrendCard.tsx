import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Line } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useMotion } from '@/hooks/use-motion';
import { REVEAL_MS } from '@/hooks/use-reveal';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { DashboardResponse } from '@/lib/insights';
import { formatMoney } from '@/lib/money';
import { buildSpendBuckets, type SpendBucket } from '@/lib/spend-charts';
import { bucketVerdict, isPartialWeek } from './SpendTrendChart';
import { RaisedCard } from './tab-kit';

/**
 * The Insights tab's trend chart, as the visual refresh draws it (board
 * R41-Insights, "Insights"): its own raised card under the big number, a bar
 * per day in the chart colour, today's bar in ink, and the days of this month
 * that have not come yet as short stubs, so the card reads as the whole month.
 *
 * It is the chart `SpendTrendChart` draws on the inner screens, with the same
 * buckets, average line and taps: touch a bar to read it, touch it again (or
 * the panel under the chart) to open that day's transactions.
 *
 * The bars are plain views and they rise by one transform on the UI thread,
 * so the chart costs no measuring pass and no render per frame.
 */

const PLOT_HEIGHT = 96;
/** What the drawing gives a day with nothing in it. */
const STUB_HEIGHT = 4;
const MIN_BAR_HEIGHT = 6;

const parseDay = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The days the drawing numbers under a month: its weeks, and its last day. */
const MONTH_TICKS = [1, 8, 15, 22];

/**
 * How the chart sits in a calendar month, when it is drawn a day at a time
 * from the 1st.
 *
 * `ahead` is the rest of the month under way: the days after today, drawn as
 * stubs so the card reads as the whole month. `monthDays` is the month's
 * length when the card then shows all of it (this month with its stubs, or a
 * month that is over), and 0 for any other period, which ends where it ends.
 */
const monthLayout = (buckets: SpendBucket[], daily: boolean, today: Date) => {
  const none = { ahead: [] as Date[], monthDays: 0 };
  if (!daily || buckets.length === 0) return none;
  const first = parseDay(buckets[0].start);
  const last = parseDay(buckets[buckets.length - 1].start);
  if (!first || !last || first.getDate() !== 1 || buckets.length !== last.getDate()) return none;
  if (first.getFullYear() !== last.getFullYear() || first.getMonth() !== last.getMonth()) {
    return none;
  }
  const monthEnd = new Date(last.getFullYear(), last.getMonth() + 1, 0).getDate();
  const ahead =
    dayKey(last) === dayKey(today)
      ? Array.from(
          { length: monthEnd - last.getDate() },
          (_, index) => new Date(last.getFullYear(), last.getMonth(), last.getDate() + index + 1)
        )
      : [];
  return { ahead, monthDays: last.getDate() + ahead.length === monthEnd ? monthEnd : 0 };
};

export function TrendCard({
  dashboard,
  onOpenRange,
}: {
  dashboard: DashboardResponse;
  /** Opens the transaction list over the bucket's own date range. */
  onOpenRange: (bucket: SpendBucket) => void;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const [selected, setSelected] = useState<number | null>(null);

  const { buckets, average, averageLabel, max, granularity } = useMemo(
    () => buildSpendBuckets(dashboard.daily_spending ?? [], dashboard.summary.daily_average),
    [dashboard.daily_spending, dashboard.summary.daily_average]
  );
  const { ahead, monthDays, todayKey } = useMemo(() => {
    const today = new Date();
    return {
      ...monthLayout(buckets, granularity === 'day', today),
      todayKey: granularity === 'day' ? dayKey(today) : null,
    };
  }, [buckets, granularity]);

  // A new period is a new chart: the old index would describe a day that is
  // no longer on screen.
  useEffect(() => setSelected(null), [dashboard.period.start, dashboard.period.end]);

  // The bars rise out of the baseline when what they say changes, and not
  // when a refresh comes back with the same month.
  const shape = buckets.map((bucket) => bucket.amount).join('|');
  const rise = useSharedValue(motion.reduced ? 1 : 0);
  useEffect(() => {
    if (motion.reduced) {
      rise.value = 1;
      return;
    }
    rise.value = 0;
    rise.value = withTiming(1, { ...motion.enter('base'), duration: REVEAL_MS });
  }, [motion, rise, shape]);
  const risen = useAnimatedStyle(() => {
    // Scaled about the baseline: the view shrinks toward its middle, so it is
    // moved down by the half it lost.
    const grown = Math.max(rise.value, 0.01);
    return {
      transform: [{ translateY: (PLOT_HEIGHT * (1 - grown)) / 2 }, { scaleY: grown }],
    };
  });

  if (buckets.length === 0) return null;

  // The average line only has meaning inside the plot, so the plot has to
  // contain it: a month with one outlier day would push it off the top.
  const ceiling = Math.max(max, average, 1);
  const scale = (amount: number) => (amount / ceiling) * (PLOT_HEIGHT - 6);
  const averageY = PLOT_HEIGHT - scale(average);

  const selectedBucket = selected != null ? (buckets[selected] ?? null) : null;
  // A whole month is numbered as the drawing numbers it, by day: the month
  // is already named above the chart. Any other period keeps its dates at the
  // first, middle and last bar, deduped, because a one-bar period would
  // otherwise print the same date three times across the axis.
  const ticks =
    monthDays > 0
      ? [...MONTH_TICKS, monthDays].map(String)
      : [...new Set([0, Math.floor((buckets.length - 1) / 2), buckets.length - 1])].map(
          (index) => buckets[index].axisLabel
        );

  const press = (index: number) => {
    if (selected === index) {
      onOpenRange(buckets[index]);
      return;
    }
    setSelected(index);
  };

  return (
    <RaisedCard lifted style={styles.card}>
      <View style={styles.plot}>
        <Animated.View style={[styles.bars, risen]}>
          {buckets.map((bucket, index) => {
            const isToday = bucket.start === todayKey;
            const empty = bucket.amount <= 0;
            return (
              // A plain Pressable, and the whole column: a two-pixel bar is
              // not hittable, and a widened target would reach into the
              // next day's.
              <Pressable
                key={bucket.start}
                accessibilityRole="button"
                accessibilityLabel={`${bucket.label}, ${formatMoney(bucket.amount)}`}
                onPress={() => press(index)}
                style={styles.slot}>
                <View
                  style={[
                    empty ? styles.stub : styles.bar,
                    {
                      height: empty ? STUB_HEIGHT : Math.max(MIN_BAR_HEIGHT, scale(bucket.amount)),
                      backgroundColor: isToday ? colors.text : empty ? colors.sunk : colors.bar,
                      opacity: selected != null && selected !== index ? 0.4 : 1,
                    },
                  ]}
                />
              </Pressable>
            );
          })}
          {ahead.map((day) => (
            <View key={dayKey(day)} testID="trend-day-ahead" style={styles.slot}>
              <View style={[styles.stub, { height: STUB_HEIGHT, backgroundColor: colors.sunk }]} />
            </View>
          ))}
        </Animated.View>

        {/* The reference line sits above the bars so it stays readable across
            a tall one, and it does not rise with them: it is what they are
            measured against. */}
        {average > 0 ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height={PLOT_HEIGHT}>
              <Line
                x1="0"
                y1={averageY}
                x2="100%"
                y2={averageY}
                stroke={colors.text}
                strokeOpacity={0.42}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            </Svg>
            <View
              style={[
                styles.averageLabel,
                { top: Math.max(0, averageY - 15), backgroundColor: colors.card },
              ]}>
              <ThemedText tone="muted" style={styles.tick}>
                {`avg ${formatMoney(average)}`}
              </ThemedText>
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.axis}>
        {ticks.map((tick) => (
          <ThemedText key={tick} tone="muted" style={styles.tick}>
            {tick}
          </ThemedText>
        ))}
      </View>

      {selectedBucket ? (
        <PressableView
          accessibilityRole="button"
          onPress={() => onOpenRange(selectedBucket)}
          style={[styles.selection, { backgroundColor: colors.sunk }]}
          pressedStyle={styles.pressed}>
          <View style={styles.selectionHead}>
            <View style={styles.selectionText}>
              <ThemedText tone="muted" numberOfLines={1} style={styles.selectionLabel}>
                {selectedBucket.label}
                {isPartialWeek(selectedBucket, averageLabel) ? ` · ${selectedBucket.days} of 7 days` : ''}
              </ThemedText>
              <ThemedText numberOfLines={1} style={[styles.selectionAmount, { color: colors.text }]}>
                {formatMoney(selectedBucket.amount)}
              </ThemedText>
            </View>
            <ThemedText style={[styles.selectionCount, { color: colors.text }]}>
              {selectedBucket.count} transaction{selectedBucket.count === 1 ? '' : 's'}
            </ThemedText>
            <LineIcon name="chev" size={18} color={colors.text} />
          </View>
          <ThemedText variant="rowSub" tone="muted" style={styles.selectionVerdict}>
            {bucketVerdict(selectedBucket, average, averageLabel)}
          </ThemedText>
        </PressableView>
      ) : (
        <ThemedText variant="rowSub" tone="muted" style={styles.hint}>
          Tap a bar to see that {averageLabel === 'per week' ? 'week' : 'day'}, and again to open
          its transactions.
        </ThemedText>
      )}
    </RaisedCard>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  plot: {
    height: PLOT_HEIGHT,
  },
  // The drawing leaves 3 between bars; each column carries half of it on
  // either side, so the row is let out by that half at both ends.
  bars: {
    height: PLOT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginHorizontal: -1.5,
  },
  slot: {
    flex: 1,
    height: PLOT_HEIGHT,
    justifyContent: 'flex-end',
    paddingHorizontal: 1.5,
  },
  bar: {
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  stub: {
    borderRadius: 2,
  },
  averageLabel: {
    position: 'absolute',
    right: 0,
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  tick: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  hint: {
    marginTop: 10,
  },
  selection: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  selectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  selectionText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingRight: 10,
  },
  selectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  selectionAmount: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  selectionCount: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  selectionVerdict: {
    marginTop: 2,
  },
  pressed: {
    opacity: 0.7,
  },
});

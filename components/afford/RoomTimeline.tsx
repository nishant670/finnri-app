import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { withAlpha } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { addMonths, monthLabel, type AffordLadder, type AffordTimelineMonth } from '@/lib/afford';
import { formatMoney, formatMoneyCompact } from '@/lib/money';

import { AffordChip, affordStyles } from './afford-ui';

const COLUMN_HEIGHT = 96;
const START_CHOICES = 9;

/**
 * Step 2 of the room ladder: room that frees up on its own. One column of
 * free room per plan month, the purchase's need as a tick on each, green
 * where it fits. EMI and loan end dates sit under the month they end, with a
 * lock opening. Tapping a start month moves the purchase and re-checks.
 */
export function RoomTimeline({
  timeline,
  freesUp,
  start,
  firstStart,
  lastStart = null,
  firstFit,
  onPickStart,
}: {
  timeline: AffordTimelineMonth[];
  freesUp: AffordLadder['frees_up'];
  /** The start month in effect. */
  start: string;
  /** The month screen A asked for: the earliest choice. */
  firstStart: string;
  /** The latest start allowed (save up: the month before `by`); none for the rest. */
  lastStart?: string | null;
  firstFit: string | null;
  onPickStart: (month: string) => void;
}) {
  const { colors } = useThemeTokens();
  const top = Math.max(1, ...timeline.map((month) => Math.max(month.room, month.need)));
  const allowed = (month: string) => !lastStart || month <= lastStart;
  const choices = Array.from({ length: START_CHOICES }, (_, index) =>
    addMonths(firstStart, index)
  ).filter(allowed);
  if (firstFit && allowed(firstFit) && !choices.includes(firstFit)) choices.push(firstFit);

  return (
    <View style={styles.wrap} testID="room-timeline">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.columns}>
        {timeline.map((month, index) => (
          <Column key={month.month} month={month} top={top} index={index} />
        ))}
      </ScrollView>

      {freesUp.length > 0 ? (
        <View style={styles.markers}>
          {freesUp.map((item) => (
            <View key={`${item.name}-${item.last_month}`} style={affordStyles.row}>
              <MaterialCommunityIcons
                name="lock-open-variant-outline"
                size={16}
                color={colors.positive}
              />
              <ThemedText style={[affordStyles.small, { color: colors.text }]}>
                {`${item.name} ends ${monthLabel(item.last_month)} · +${formatMoney(item.amount)} from ${monthLabel(addMonths(item.last_month, 1))}`}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}

      {choices.length > 1 ? (
        <ThemedText tone="muted" style={affordStyles.small}>
          Start in
        </ThemedText>
      ) : null}
      {choices.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}>
          {choices.map((month) => (
            <AffordChip
              key={month}
              testID={`start-${month}`}
              label={month === firstFit ? `${monthLabel(month)} · fits` : monthLabel(month)}
              icon={month === firstFit ? 'check' : undefined}
              selected={month === start}
              onPress={() => onPickStart(month)}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function Column({ month, top, index }: { month: AffordTimelineMonth; top: number; index: number }) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const height = (Math.max(0, month.room) / top) * COLUMN_HEIGHT;
  const needAt = (month.need / top) * COLUMN_HEIGHT;
  const grown = useSharedValue(motion.reduced ? height : 0);
  const unlocked = month.ending.length > 0;

  useEffect(() => {
    if (motion.reduced) {
      grown.value = height;
      return;
    }
    // An EMI ending is the one column that springs: the room it frees is news.
    const delay = index * motion.stagger(1, 'fields');
    grown.value = withDelay(
      delay,
      unlocked ? motion.springTo(height) : withTiming(height, motion.enter('sheet'))
    );
  }, [grown, height, index, motion, unlocked]);

  const style = useAnimatedStyle(() => ({ height: grown.value }));
  const hue = month.fits ? colors.positive : colors.negative;

  return (
    <View
      testID={`room-column-${month.month}`}
      style={styles.column}
      accessible
      accessibilityLabel={`${monthLabel(month.month)}: room ${formatMoney(month.room)}, ${month.fits ? 'fits' : 'short'}`}>
      <View style={styles.columnArea}>
        <Animated.View
          style={[
            styles.columnBar,
            { backgroundColor: withAlpha(hue, 0.3), borderColor: hue },
            style,
          ]}
        />
        <View style={[styles.needTick, { bottom: needAt, backgroundColor: colors.accent }]} />
      </View>
      {unlocked ? (
        <MaterialCommunityIcons
          name="lock-open-variant-outline"
          size={14}
          color={colors.positive}
        />
      ) : (
        <View style={styles.iconSpace} />
      )}
      <ThemedText style={[affordStyles.small, { color: colors.text }]}>
        {monthLabel(month.month)}
      </ThemedText>
      <ThemedText tone="muted" style={styles.tiny}>
        {formatMoneyCompact(month.room)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  columns: { gap: 10, paddingVertical: 4 },
  column: { width: 48, alignItems: 'center', gap: 4 },
  columnArea: { height: COLUMN_HEIGHT, width: 28, justifyContent: 'flex-end' },
  columnBar: { width: '100%', borderRadius: 6, borderWidth: 1 },
  needTick: { position: 'absolute', left: -4, right: -4, height: 2, borderRadius: 1 },
  iconSpace: { height: 14 },
  tiny: { fontSize: 11, lineHeight: 14 },
  markers: { gap: 6 },
  chips: { gap: 8 },
});

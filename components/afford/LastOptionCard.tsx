import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  monthLabel,
  pauseFor,
  pauseKey,
  type AffordLadder,
  type AffordLastOptionItem,
  type AffordPause,
} from '@/lib/afford';
import { formatMoney } from '@/lib/money';

import { AffordChip, affordStyles } from './afford-ui';

export const LAST_OPTION_BODY =
  "Your SIPs and investments are how your money grows. We'd use everything above first.";

/**
 * Step 3 of the room ladder, and only ever the last (A4). While the plan
 * fits it reads "Not needed" and cannot be opened. When the chosen start is
 * still short after cuts, it first points to a later start that would close
 * the gap, then offers "Show last option". Never pre-filled; grey, no
 * celebration.
 */
export function LastOptionCard({
  lastOption,
  pauses,
  months,
  onPause,
  onStartLater,
  onOpen,
}: {
  lastOption: AffordLadder['last_option'];
  pauses: AffordPause[];
  /** How long a pause runs: the plan's months. */
  months: number;
  onPause: (pause: AffordPause, on: boolean) => void;
  onStartLater: (month: string) => void;
  onOpen: () => void;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const reveal = useScrollReveal();
  const [open, setOpen] = useState(false);
  const chosen = new Set(pauses.map(pauseKey));
  const showList = open || pauses.length > 0;

  const header = (
    <View style={affordStyles.row}>
      <MaterialCommunityIcons name="shield-outline" size={20} color={colors.muted} />
      <ThemedText style={[styles.title, { color: colors.mutedStrong }]}>
        Pause investing (last option)
      </ThemedText>
    </View>
  );

  if (!lastOption.needed && pauses.length === 0) {
    return (
      <View
        testID="last-option-not-needed"
        accessibilityState={{ disabled: true }}
        style={[styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}>
        {header}
        <ThemedText tone="muted" style={affordStyles.body}>
          Not needed. Your investments stay as they are.
        </ThemedText>
      </View>
    );
  }

  const isOn = (item: AffordLastOptionItem) => chosen.has(pauseKey(pauseFor(item, months)));

  return (
    <View
      testID="last-option"
      {...(reveal ? reveal.target('last-option') : {})}
      style={[styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}>
      {header}
      <ThemedText tone="muted" style={affordStyles.body}>
        {LAST_OPTION_BODY}
      </ThemedText>

      {lastOption.later_start_fits && !showList ? (
        <View style={styles.later}>
          <ThemedText
            testID="last-option-later-line"
            style={[affordStyles.body, { color: colors.text }]}>
            {`Starting in ${monthLabel(lastOption.later_start_fits)} would close it without this.`}
          </ThemedText>
          <Button
            testID="last-option-later"
            variant="outline"
            height={40}
            label={`Start in ${monthLabel(lastOption.later_start_fits)}`}
            onPress={() => onStartLater(lastOption.later_start_fits as string)}
          />
        </View>
      ) : null}

      {showList ? (
        <Animated.View entering={motion.revealEntering()} style={styles.list}>
          {lastOption.items.map((item) => {
            const on = isOn(item);
            return (
              <View key={`${item.kind}-${item.subscription_id ?? item.name}`} style={styles.item}>
                <View style={styles.itemText}>
                  <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                    {item.name}
                  </ThemedText>
                  <ThemedText tone="muted" style={affordStyles.small}>
                    {`${formatMoney(item.amount)} a month`}
                  </ThemedText>
                </View>
                <AffordChip
                  testID={`pause-${item.subscription_id ?? item.kind}`}
                  label={`Pause for ${months} month${months === 1 ? '' : 's'}`}
                  selected={on}
                  onPress={() => onPause(pauseFor(item, months), !on)}
                />
              </View>
            );
          })}
        </Animated.View>
      ) : (
        <Button
          testID="last-option-show"
          variant="outline"
          height={40}
          label="Show last option"
          onPress={() => {
            reveal?.expect('last-option', { align: 'end' });
            setOpen(true);
            onOpen();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10, borderStyle: 'dashed' },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  later: { gap: 8 },
  list: { gap: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemText: { flex: 1, gap: 2 },
});

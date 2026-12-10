import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
import { withAlpha } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  cutEvidence,
  cutOptions,
  maxCustomCut,
  MIN_LEFT_AFTER_CUT,
  readAmountInput,
  type AffordEveryday,
} from '@/lib/afford';
import { categoryTile, categoryVisual } from '@/lib/categories';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';

import { AffordChip, affordStyles } from './afford-ui';

const COIN_RISE = 28;

/**
 * Step 1 of the room ladder: one everyday category. The usual month as a
 * two-tone bar with the cut shaded at its right end, one line of evidence
 * (the cheapest month the user really had, or a blown budget), and the
 * chips. Tapping the chosen chip again takes the cut back.
 */
export function CutCard({
  row,
  cut,
  onCut,
}: {
  row: AffordEveryday;
  cut: number;
  onCut: (amount: number) => void;
}) {
  const theme = useThemeTokens();
  const { colors } = theme;
  const reveal = useScrollReveal();
  const visual = categoryVisual(row.category);
  const tile = categoryTile(visual, theme.mode);
  const options = cutOptions(row);
  const matched = options.find((option) => option.amount === cut);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [coin, setCoin] = useState(0);
  const evidence = cutEvidence(row);
  const shaded = row.usual > 0 ? Math.min(1, (cut || row.suggested) / row.usual) : 0;
  const revealKey = `cut-${row.category}`;

  const choose = (amount: number) => {
    haptics.select();
    const next = amount === cut ? 0 : amount;
    if (next > 0) setCoin((count) => count + 1);
    onCut(next);
  };

  const applyCustom = () => {
    const value = readAmountInput(custom);
    if (!value || value <= 0) return;
    // A cut of the whole usual would make a ₹0 budget: leave a little.
    if (value > maxCustomCut(row)) {
      setCustomError(`Leave at least ${formatMoney(MIN_LEFT_AFTER_CUT)} a month for this.`);
      return;
    }
    setCustomError(null);
    setCustomOpen(false);
    choose(value);
  };

  return (
    <View
      testID={`cut-card-${row.category}`}
      {...(reveal ? reveal.target(revealKey) : {})}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={affordStyles.row}>
        <View style={[styles.tile, { backgroundColor: tile.background }]}>
          <MaterialCommunityIcons name={visual.icon} size={18} color={tile.foreground} />
        </View>
        <View style={styles.titleBlock}>
          <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
            {row.category}
          </ThemedText>
          <ThemedText tone="muted" style={affordStyles.small}>
            {`Usually ${formatMoney(row.usual)} a month`}
          </ThemedText>
        </View>
        {cut > 0 ? (
          <ThemedText
            testID={`cut-amount-${row.category}`}
            style={[styles.cut, { color: colors.positive }]}>
            {formatMoney(-cut)}
          </ThemedText>
        ) : null}
      </View>

      <View style={[styles.track, { backgroundColor: withAlpha(visual.color, 0.35) }]}>
        <View
          style={[
            styles.shade,
            {
              width: `${shaded * 100}%`,
              backgroundColor: cut > 0 ? colors.positive : withAlpha(colors.text, 0.15),
            },
          ]}
        />
      </View>

      {evidence ? (
        <ThemedText tone="muted" style={affordStyles.small}>
          {evidence}
        </ThemedText>
      ) : null}

      <View style={affordStyles.chips}>
        {options.map((option) => (
          <AffordChip
            key={option.key}
            testID={`cut-${row.category}-${option.key}`}
            label={option.label}
            selected={matched?.key === option.key}
            onPress={() => choose(option.amount)}
          />
        ))}
        <AffordChip
          testID={`cut-${row.category}-custom`}
          label={cut > 0 && !matched ? `Custom (${formatMoney(-cut)})` : 'Custom'}
          selected={cut > 0 && !matched}
          onPress={() => {
            haptics.select();
            setCustom(cut > 0 ? String(cut) : '');
            reveal?.expect(revealKey, { align: 'end' });
            setCustomOpen((open) => !open);
          }}
        />
        {coin > 0 ? <CoinPop key={coin} /> : null}
      </View>

      {customOpen ? (
        <View style={affordStyles.row}>
          <TextInput
            testID={`cut-${row.category}-custom-input`}
            accessibilityLabel={`Custom cut for ${row.category}`}
            value={custom}
            onChangeText={(text) => {
              setCustom(text);
              setCustomError(null);
            }}
            keyboardType="number-pad"
            placeholder="Amount a month"
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            onSubmitEditing={applyCustom}
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong }]}
          />
          <Button
            testID={`cut-${row.category}-custom-apply`}
            variant="outline"
            height={40}
            label="Use"
            onPress={applyCustom}
          />
        </View>
      ) : null}
      {customOpen && customError ? (
        <ThemedText
          testID={`cut-${row.category}-custom-error`}
          style={[affordStyles.small, { color: colors.negative }]}>
          {customError}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** A coin that rises off the chips and fades: the cut leaving for the gap meter. */
function CoinPop() {
  const motion = useMotion();
  const { colors } = useThemeTokens();
  const rise = useSharedValue(motion.reduced ? 1 : 0);
  useEffect(() => {
    if (!motion.reduced) rise.value = withTiming(1, motion.enter('sheet'));
  }, [motion, rise]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - rise.value,
    transform: [{ translateY: -COIN_RISE * rise.value }],
  }));
  if (motion.reduced) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.coin, { backgroundColor: colors.positive }, style]}>
      <MaterialCommunityIcons name="currency-inr" size={10} color={colors.card} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  titleBlock: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  cut: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  track: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  shade: { height: '100%' },
  input: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  coin: {
    position: 'absolute',
    right: 0,
    top: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

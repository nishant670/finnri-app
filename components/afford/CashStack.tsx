import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { formatMoney } from '@/lib/money';

import { affordStyles } from './afford-ui';

const HEIGHT = 160;

/**
 * Pay in full: the cash the user has (tracked bank and wallet balances) as a
 * stack, with the price drawn as a line across it. Blocks rise in one after
 * another; under reduced motion the stack is simply there.
 */
export function CashStack({
  cash,
  price,
}: {
  cash: { total: number; accounts: { name: string; balance: number }[] };
  price: number;
}) {
  const { colors } = useThemeTokens();
  const scale = Math.max(cash.total, price, 1);
  const accounts = cash.accounts.filter((account) => account.balance > 0);
  const priceAt = (price / scale) * HEIGHT;
  const short = cash.total < price;

  return (
    <View testID="cash-stack" style={styles.wrap}>
      <View style={[styles.area, { borderColor: colors.border }]}>
        <View style={styles.stack}>
          {accounts.map((account, index) => (
            <CashBlock
              key={`${account.name}-${index}`}
              height={(account.balance / scale) * HEIGHT}
              index={index}
              color={withAlpha(colors.positive, 0.25 + 0.15 * (index % 3))}
              label={account.name}
            />
          ))}
        </View>
        <View
          style={[
            styles.priceLine,
            { bottom: priceAt, borderColor: short ? colors.negative : colors.text },
          ]}>
          <ThemedText
            style={[
              affordStyles.small,
              affordStyles.bold,
              styles.priceLabel,
              { color: colors.text, backgroundColor: colors.card },
            ]}>
            {`Price ${formatMoney(price)}`}
          </ThemedText>
        </View>
      </View>
      <ThemedText testID="cash-stack-total" style={[affordStyles.body, { color: colors.text }]}>
        {`You have ${formatMoney(cash.total)} in tracked accounts`}
      </ThemedText>
    </View>
  );
}

function CashBlock({
  height,
  index,
  color,
  label,
}: {
  height: number;
  index: number;
  color: string;
  label: string;
}) {
  const motion = useMotion();
  const { colors } = useThemeTokens();
  const shown = useSharedValue(motion.reduced ? height : 0);
  useEffect(() => {
    if (motion.reduced) {
      shown.value = height;
      return;
    }
    shown.value = withDelay(
      index * motion.duration('instant'),
      withTiming(height, motion.enter('base'))
    );
  }, [height, index, motion, shown]);
  const style = useAnimatedStyle(() => ({ height: shown.value }));
  return (
    <Animated.View
      style={[styles.block, { backgroundColor: color, borderColor: colors.card }, style]}>
      {height > 18 ? (
        <ThemedText numberOfLines={1} style={[affordStyles.small, { color: colors.text }]}>
          {label}
        </ThemedText>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  area: {
    height: HEIGHT,
    borderBottomWidth: 1,
    justifyContent: 'flex-end',
  },
  stack: { width: '55%', flexDirection: 'column-reverse' },
  block: {
    borderTopWidth: 2,
    borderRadius: 4,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  priceLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 2,
    borderStyle: 'dashed',
  },
  priceLabel: { position: 'absolute', right: 0, top: -18, paddingHorizontal: 4 },
});

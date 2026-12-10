import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AffordCard, NoCheck, VerdictChip, affordStyles } from '@/components/afford/afford-ui';
import { CashStack } from '@/components/afford/CashStack';
import { DataSheet } from '@/components/afford/DataSheet';
import { MoneyBar, barBuildTime } from '@/components/afford/MoneyBar';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { PressableView } from '@/components/ui/PressableView';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { StateView } from '@/components/ui/StateView';
import { useAffordStore, runAffordCheck } from '@/hooks/use-afford-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { baselineLine, monthLabel, readAmountInput } from '@/lib/afford';
import { track } from '@/lib/analytics';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';

/**
 * Screen B: the month as one bar, the purchase dropped into what is left,
 * and the verdict. "Based on Oct–Nov · 2 months" opens the data sheet.
 */
export default function PlanPurchaseMonthScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const motion = useMotion();
  const bottomInset = useBottomInset(16);
  const token = useAuthStore((state) => state.token);
  const item = useAffordStore((state) => state.item);
  const pay = useAffordStore((state) => state.pay);
  const result = useAffordStore((state) => state.result);
  const loading = useAffordStore((state) => state.loading);
  const error = useAffordStore((state) => state.error);
  const baseline = useAffordStore((state) => state.baseline);
  const setBaseline = useAffordStore((state) => state.setBaseline);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [takeHome, setTakeHome] = useState('');

  useEffect(() => {
    if (!item) return;
    runAffordCheck(token);
    // Once on arrival; edits on the data sheet re-run it themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One event and one haptic, for the first answer only: later answers come
  // from Room (cuts, start moves) while this screen is hidden under it, and
  // the gap meter speaks for those. The event carries the verdict, never a
  // name or an amount.
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (!result) return;
    const key = `${result.verdict.state}:${result.verdict.gap}`;
    if (answered.current === key) return;
    const first = answered.current === null;
    answered.current = key;
    if (!first) return;
    track('afford_checked', result.verdict.state);
    const timer = setTimeout(
      () => (result.verdict.state === 'short' ? haptics.rejected() : haptics.saved()),
      barBuildTime(motion) + motion.duration('sheet')
    );
    return () => clearTimeout(timer);
  }, [motion, result]);

  const changeBaseline = (patch: Parameters<typeof setBaseline>[0]) => {
    setBaseline(patch);
    runAffordCheck(token);
  };

  if (!item || !pay) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
        <NoCheck onBack={() => router.back()} />
      </SafeAreaView>
    );
  }
  const isFull = pay.mode === 'full';
  const short = result?.verdict.state === 'short';
  const noIncome = result?.baseline.income_source === 'none';

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <ScreenHeader title="Can I afford it?" subtitle={item.name} onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {!result && loading ? (
          <SkeletonFrame label="Checking your month" testID="afford-skeleton">
            <SkeletonRows count={3} lines={2} />
          </SkeletonFrame>
        ) : !result && error ? (
          <StateView
            icon="wifi-off"
            title="The check did not run"
            message={error}
            actionLabel="Try again"
            onAction={() => runAffordCheck(token)}
          />
        ) : result ? (
          <>
            {noIncome ? (
              <AffordCard testID="afford-take-home">
                <ThemedText style={[affordStyles.sectionTitle, { color: colors.text }]}>
                  {"What's your monthly take-home?"}
                </ThemedText>
                <ThemedText tone="muted" style={affordStyles.small}>
                  No income is logged yet. This is used for this check only.
                </ThemedText>
                <View style={affordStyles.row}>
                  <TextInput
                    testID="afford-take-home-input"
                    accessibilityLabel="Monthly take-home"
                    value={takeHome}
                    onChangeText={setTakeHome}
                    keyboardType="number-pad"
                    placeholder="60000"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.accent}
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong }]}
                  />
                  <Button
                    testID="afford-take-home-apply"
                    variant="outline"
                    height={40}
                    label="Check"
                    onPress={() => {
                      const value = readAmountInput(takeHome);
                      if (value && value > 0) changeBaseline({ income_override: value });
                    }}
                  />
                </View>
              </AffordCard>
            ) : null}

            <AffordCard>
              {isFull && result.cash ? (
                <CashStack cash={result.cash} price={item.price} />
              ) : (
                <MoneyBar month={result.month} need={result.need} itemKind={item.kind} />
              )}
              <VerdictChip
                verdict={result.verdict}
                mode={pay.mode}
                cashShortBy={result.cash?.short_by}
                early={result.baseline.confidence === 'early'}
                delay={barBuildTime(motion) + motion.duration('sheet')}
              />
              {!isFull && result.need > 0 ? (
                <ThemedText tone="muted" style={affordStyles.small}>
                  {`${item.name} needs ${formatMoney(result.need)} a month${
                    result.start ? ` from ${monthLabel(result.start)}` : ''
                  }`}
                </ThemedText>
              ) : null}
              {isFull && short && result.save_up ? (
                <ThemedText
                  testID="afford-save-suggestion"
                  style={[affordStyles.body, { color: colors.text }]}>
                  {`Save ${formatMoney(result.save_up.monthly)} a month for ${result.save_up.months} month${
                    result.save_up.months === 1 ? '' : 's'
                  }`}
                </ThemedText>
              ) : null}
            </AffordCard>

            <PressableView
              testID="afford-baseline"
              accessibilityRole="button"
              accessibilityLabel={`${baselineLine(result.baseline)}. See what was used`}
              onPress={() => setSheetOpen(true)}
              pressedStyle={affordStyles.pressed}
              style={styles.baseline}>
              <MaterialCommunityIcons name="information-outline" size={16} color={colors.muted} />
              <ThemedText tone="muted" style={[affordStyles.small, styles.underline]}>
                {baselineLine(result.baseline)}
              </ThemedText>
            </PressableView>
            {result.baseline.left_out.length > 0 ? (
              <ThemedText tone="muted" style={affordStyles.small}>
                {result.baseline.left_out
                  .map((left) =>
                    left.reason === 'thin'
                      ? `${monthLabel(left.month)} looks lightly logged, so we left it out.`
                      : left.reason === 'one_off'
                        ? `${monthLabel(left.month)} looks like a one-off month, so we left it out.`
                        : `${monthLabel(left.month)} is left out.`
                  )
                  .join(' ')}
              </ThemedText>
            ) : null}
            {error ? (
              <ThemedText style={[affordStyles.small, { color: colors.negative }]}>
                {error}
              </ThemedText>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {result ? (
        <View
          style={[styles.footer, { paddingBottom: bottomInset, borderTopColor: colors.border }]}>
          {result.verdict.state === 'fits' ? (
            <Button
              testID="afford-to-plan"
              label="See my plan"
              onPress={() => router.push('/plan-purchase/plan')}
            />
          ) : (
            <Button
              testID="afford-make-room"
              label="Make room"
              onPress={() => router.push('/plan-purchase/room')}
            />
          )}
        </View>
      ) : null}

      <DataSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        baseline={result?.baseline ?? emptyBaseline}
        income={result?.month.income ?? 0}
        input={baseline}
        onChange={changeBaseline}
      />
    </SafeAreaView>
  );
}

const emptyBaseline = {
  months: [],
  left_out: [],
  available: [],
  confidence: 'normal' as const,
  income_source: 'logged' as const,
  meal_card: 0,
  paid_for_others: 0,
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 14 },
  baseline: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  input: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});

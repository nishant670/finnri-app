import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AffordCard, AffordChip, NoCheck, affordStyles } from '@/components/afford/afford-ui';
import { CutCard } from '@/components/afford/CutCard';
import { GapMeter } from '@/components/afford/GapMeter';
import { LastOptionCard } from '@/components/afford/LastOptionCard';
import { RoomTimeline } from '@/components/afford/RoomTimeline';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { RevealScrollView } from '@/components/ui/RevealScrollView';
import { CUT_DEBOUNCE_MS, runAffordCheck, useAffordStore } from '@/hooks/use-afford-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { addMonths, monthOf, planMonths, sortEveryday } from '@/lib/afford';
import { track } from '@/lib/analytics';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';

/**
 * Screen C, the room ladder (§1): trim everyday spending first, then wait
 * for room to free up, and only as a last option pause investing. The gap
 * meter sticks to the top. Every tap re-posts; the server does the maths.
 */
export default function PlanPurchaseRoomScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const bottomInset = useBottomInset(16);
  const token = useAuthStore((state) => state.token);
  const item = useAffordStore((state) => state.item);
  const pay = useAffordStore((state) => state.pay);
  const result = useAffordStore((state) => state.result);
  const cuts = useAffordStore((state) => state.cuts);
  const drops = useAffordStore((state) => state.drops);
  const setDrop = useAffordStore((state) => state.setDrop);
  const pauses = useAffordStore((state) => state.pauses);
  const firstGap = useAffordStore((state) => state.firstGap);
  const error = useAffordStore((state) => state.error);
  const setCut = useAffordStore((state) => state.setCut);
  const setStartOverride = useAffordStore((state) => state.setStartOverride);
  const setPause = useAffordStore((state) => state.setPause);

  if (!item || !pay || !result) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
        <NoCheck onBack={() => router.back()} />
      </SafeAreaView>
    );
  }

  const months = planMonths(pay, result);
  // Anchored to what screen A asked for (save up sends no start: it saves
  // from this month, as a goal does), never to the answer's start, which
  // moves with every tap.
  const firstStart =
    pay.start ?? (pay.mode === 'save_up' ? monthOf(new Date()) : addMonths(monthOf(new Date()), 1));
  // Saving up by a month: starting at or after it leaves nothing to save in.
  const lastStart = pay.mode === 'save_up' && pay.by ? addMonths(pay.by, -1) : null;
  const withinPlan = (month: string | null) =>
    month && (!lastStart || month <= lastStart) ? month : null;
  const lastOption = {
    ...result.ladder.last_option,
    later_start_fits: withinPlan(result.ladder.last_option.later_start_fits),
  };

  const cut = (category: string, amount: number) => {
    setCut(category, amount);
    if (amount > 0) track('afford_cut_tapped');
    runAffordCheck(token, CUT_DEBOUNCE_MS);
  };
  const drop = (subscriptionId: number, on: boolean) => {
    haptics.select();
    setDrop(subscriptionId, on);
    if (on) track('afford_cut_tapped');
    runAffordCheck(token, CUT_DEBOUNCE_MS);
  };
  const moveStart = (month: string) => {
    haptics.select();
    setStartOverride(month === firstStart ? null : month);
    track('afford_start_moved');
    runAffordCheck(token);
  };

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <ScreenHeader title="Make room" subtitle={item.name} onBack={() => router.back()} />
      <RevealScrollView
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}>
        <View style={[styles.sticky, { backgroundColor: colors.background }]}>
          <GapMeter
            verdict={result.verdict}
            firstGap={firstGap ?? result.verdict.gap}
            mode={pay.mode}
            savingMonthly={result.save_up?.monthly}
          />
          {error ? (
            <ThemedText style={[affordStyles.small, { color: colors.negative }]}>
              {error}
            </ThemedText>
          ) : null}
        </View>

        <Step number={1} title="Everyday spending">
          {result.ladder.everyday.length === 0 ? (
            <ThemedText tone="muted" style={affordStyles.body}>
              No everyday spending logged in these months.
            </ThemedText>
          ) : (
            sortEveryday(result.ladder.everyday).map((row) => (
              <CutCard
                key={row.category}
                row={row}
                cut={cuts[row.category] ?? 0}
                onCut={(amount) => cut(row.category, amount)}
              />
            ))
          )}
          {result.ladder.subscriptions.length > 0 ? (
            <AffordCard testID="afford-subscriptions">
              <ThemedText style={[styles.cardTitle, { color: colors.text }]}>
                Drop a subscription
              </ThemedText>
              {result.ladder.subscriptions.map((sub) => {
                const dropped = drops.includes(sub.subscription_id);
                return (
                  <View key={sub.subscription_id} style={[styles.line, styles.subRow]}>
                    <View style={styles.flex}>
                      <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                        {sub.name}
                      </ThemedText>
                      <ThemedText tone="muted" style={affordStyles.small}>
                        {`${formatMoney(sub.amount)} a month`}
                      </ThemedText>
                    </View>
                    <AffordChip
                      testID={`drop-${sub.subscription_id}`}
                      label={dropped ? `Dropped (${formatMoney(-sub.amount)})` : 'Drop it'}
                      selected={dropped}
                      onPress={() => drop(sub.subscription_id, !dropped)}
                    />
                  </View>
                );
              })}
              <ThemedText tone="muted" style={affordStyles.small}>
                Counted here only: cancel it in Bills &amp; dues when you do.
              </ThemedText>
            </AffordCard>
          ) : null}
        </Step>

        <Step number={2} title="Room that frees up on its own">
          <RoomTimeline
            timeline={result.timeline}
            freesUp={result.ladder.frees_up}
            start={result.start}
            firstStart={firstStart}
            lastStart={lastStart}
            firstFit={withinPlan(result.verdict.first_fit_month)}
            onPickStart={moveStart}
          />
        </Step>

        <Step number={3} title="Last option">
          <LastOptionCard
            lastOption={lastOption}
            pauses={pauses}
            months={months}
            onPause={(pause, on) => {
              haptics.toggle(on);
              setPause(pause, on);
              runAffordCheck(token);
            }}
            onStartLater={moveStart}
            onOpen={() => track('afford_last_option_opened')}
          />
        </Step>

        {result.ladder.fixed.length > 0 ? (
          <AffordCard muted testID="afford-fixed">
            <View style={affordStyles.row}>
              <MaterialCommunityIcons name="lock-outline" size={18} color={colors.muted} />
              <ThemedText style={[styles.cardTitle, { color: colors.text }]}>
                {"Fixed: we don't touch these"}
              </ThemedText>
            </View>
            {result.ladder.fixed.map((fixed, index) => (
              <View key={`${fixed.name}-${index}`} style={styles.line}>
                <ThemedText tone="muted" style={affordStyles.body}>
                  {fixed.name}
                </ThemedText>
                <ThemedText tone="muted" style={affordStyles.body}>
                  {formatMoney(fixed.amount)}
                </ThemedText>
              </View>
            ))}
          </AffordCard>
        ) : null}
        <ThemedText tone="muted" style={affordStyles.small}>
          Based on what you logged. You pick every cut.
        </ThemedText>
      </RevealScrollView>
      <View style={[styles.footer, { paddingBottom: bottomInset, borderTopColor: colors.border }]}>
        <Button
          testID="afford-room-to-plan"
          label="See my plan"
          onPress={() => router.push('/plan-purchase/plan')}
        />
      </View>
    </SafeAreaView>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.step}>
      <View style={affordStyles.row}>
        <View style={[affordStyles.stepNumber, { backgroundColor: colors.text }]}>
          <ThemedText style={[affordStyles.small, affordStyles.bold, { color: colors.background }]}>
            {String(number)}
          </ThemedText>
        </View>
        <ThemedText
          accessibilityRole="header"
          style={[affordStyles.sectionTitle, { color: colors.text }]}>
          {title}
        </ThemedText>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, gap: 18 },
  sticky: { paddingTop: 8, paddingBottom: 8, gap: 4 },
  step: { gap: 12 },
  cardTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  subRow: { alignItems: 'center' },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});

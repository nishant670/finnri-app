import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AffordCard, NoCheck, VerdictChip, affordStyles } from '@/components/afford/afford-ui';
import { GoalFormSheet } from '@/components/goals/GoalFormSheet';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { useAffordStore } from '@/hooks/use-afford-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  addMonths,
  budgetStepNote,
  commitBudgetSteps,
  firstDueDate,
  goalKindFor,
  monthLabel,
  monthOf,
  planBudgets,
  planHeadline,
  planMonths,
  type BudgetStep,
} from '@/lib/afford';
import { track } from '@/lib/analytics';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchBudgets, type Budget } from '@/lib/budgets';
import { createGoal, type GoalInput } from '@/lib/goals';
import { haptics } from '@/lib/haptics';
import { formatMoney, toAmountString } from '@/lib/money';

/**
 * Screen D: the plan as a receipt, and the actions that make it real through
 * flows that already exist. Cuts become budgets (created or lowered, never
 * raised; a pledged budget is left as it is), an EMI opens the recurring
 * form filled in, and saving up starts a goal (A6).
 */
export default function PlanPurchasePlanScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const dialog = useAppDialog();
  const bottomInset = useBottomInset(16);
  const token = useAuthStore((state) => state.token);
  const item = useAffordStore((state) => state.item);
  const pay = useAffordStore((state) => state.pay);
  const result = useAffordStore((state) => state.result);
  const cuts = useAffordStore((state) => state.cuts);
  const drops = useAffordStore((state) => state.drops);
  const emiAdded = useAffordStore((state) => state.emiAdded);
  const pauses = useAffordStore((state) => state.pauses);
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [budgetsSet, setBudgetsSet] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const inFlight = useRef(false);
  const openingEmi = useRef(false);
  // Free again once the form has handed back to this screen.
  useFocusEffect(
    useCallback(() => {
      openingEmi.current = false;
    }, [])
  );

  const hasCheck = Boolean(item && result);
  useEffect(() => {
    if (!hasCheck) return;
    let live = true;
    fetchBudgets(token)
      .then((list) => live && setBudgets(list))
      .catch(() => live && setBudgets([]));
    return () => {
      live = false;
    };
  }, [hasCheck, token]);

  const steps: BudgetStep[] = useMemo(
    () => (result ? planBudgets(result.ladder.everyday, cuts, budgets ?? []) : []),
    [budgets, cuts, result]
  );
  const goalMonth = result?.save_up?.by || pay?.by || null;
  // One object per check: a new one each render would reset the open form.
  const goalStarter = useMemo(
    () =>
      item
        ? {
            kind: goalKindFor(item.kind),
            name: item.name,
            target: item.price,
            month: goalMonth,
            monthly: goalMonth ? null : (result?.save_up?.monthly ?? pay?.monthly ?? null),
          }
        : null,
    [goalMonth, item, pay?.monthly, result?.save_up?.monthly]
  );
  if (!item || !pay || !result) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
        <NoCheck onBack={() => router.back()} />
      </SafeAreaView>
    );
  }

  const months = planMonths(pay, result);
  const start = result.start || pay.start || '';
  const waitsFor = result.ladder.frees_up.filter((free) => start && free.last_month < start);
  const writes = steps.filter((step) => step.action === 'create' || step.action === 'lower');
  const saveUp =
    pay.mode === 'save_up' ||
    (pay.mode === 'full' && result.save_up !== null && result.verdict.state === 'short');

  const setTheseBudgets = async () => {
    // A ref, not state: a second tap in the same frame must not plan again.
    if (!token || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      // Budgets may have changed since this screen opened: plan against today's list.
      const fresh = await fetchBudgets(token);
      const plan = planBudgets(result.ladder.everyday, cuts, fresh);
      const { changed, failed } = await commitBudgetSteps(token, plan);
      // What is saved now decides the next try: a lowered budget stays lowered.
      const after = await fetchBudgets(token).catch(() => fresh);
      setBudgets(after);
      if (changed > 0) track('afford_committed', pay.mode);
      if (failed) {
        await dialog.alert({
          title: changed > 0 ? 'Some budgets were set' : 'Not saved',
          message:
            changed > 0
              ? 'Try again for the rest.'
              : getFriendlyErrorMessage(failed, 'Unable to save these budgets.'),
          tone: changed > 0 ? 'warning' : 'error',
        });
        return;
      }
      setBudgetsSet(true);
      haptics.saved();
      await dialog.alert({
        title: changed === 1 ? 'Budget set' : 'Budgets set',
        message: 'Budget alerts will tell you how the plan is going, month by month.',
        tone: 'success',
      });
    } catch (err) {
      await dialog.alert({
        title: 'Not saved',
        message: getFriendlyErrorMessage(err, 'Unable to save these budgets.'),
        tone: 'error',
      });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  // The recurring form opens over this plan and comes back here when it
  // closes; afford_committed waits for the loan to be saved.
  const addEmi = () => {
    if (openingEmi.current) return;
    openingEmi.current = true;
    router.push({
      pathname: '/subscriptions',
      params: {
        source: 'afford',
        kind: 'loan',
        name: item.name,
        amount: toAmountString(pay.monthly ?? result.need),
        totalEmis: String(pay.months ?? months),
        nextDueDate: firstDueDate(start || addMonths(monthOf(new Date()), 1)),
      },
    });
  };

  const startGoal = async (input: GoalInput) => {
    if (!token) throw new Error('Please sign in again.');
    if (inFlight.current) return;
    inFlight.current = true;
    let goal;
    try {
      goal = await createGoal(token, input);
    } finally {
      inFlight.current = false;
    }
    haptics.saved();
    track('goal_created');
    track('afford_committed', pay.mode);
    setGoalOpen(false);
    router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } });
  };

  const pauseEnds = start ? addMonths(start, months) : '';

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <ScreenHeader title="Your plan" subtitle={item.name} onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <AffordCard testID="afford-receipt">
          <ThemedText
            testID="afford-plan-headline"
            style={[styles.headline, { color: colors.text }]}>
            {planHeadline(item, pay, result)}
          </ThemedText>
          <VerdictChip
            verdict={result.verdict}
            mode={pay.mode}
            cashShortBy={result.cash?.short_by}
            early={result.baseline.confidence === 'early'}
          />

          <View style={[styles.rule, { borderColor: colors.border }]} />
          <ThemedText style={[styles.label, { color: colors.text }]}>Make room</ThemedText>
          {steps.length === 0 && drops.length === 0 ? (
            <ThemedText tone="muted" style={affordStyles.body}>
              No cuts picked.
            </ThemedText>
          ) : (
            steps.map((step) => (
              <View key={step.category} testID={`plan-cut-${step.category}`} style={styles.line}>
                <ThemedText style={[affordStyles.body, styles.lineName, { color: colors.text }]}>
                  {step.category}
                </ThemedText>
                <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                  {`${formatMoney(-step.cut)} a month`}
                </ThemedText>
                <ThemedText tone="muted" style={affordStyles.small}>
                  {step.action === 'one_off'
                    ? `(${budgetStepNote(step)})`
                    : `→ ${budgetStepNote(step)}`}
                </ThemedText>
              </View>
            ))
          )}

          {result.ladder.subscriptions
            .filter((sub) => drops.includes(sub.subscription_id))
            .map((sub) => (
              <View
                key={`sub-${sub.subscription_id}`}
                testID={`plan-drop-${sub.subscription_id}`}
                style={styles.line}>
                <ThemedText style={[affordStyles.body, styles.lineName, { color: colors.text }]}>
                  {sub.name}
                </ThemedText>
                <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                  {`${formatMoney(-sub.amount)} a month`}
                </ThemedText>
                <ThemedText tone="muted" style={affordStyles.small}>
                  (cancel it in Bills &amp; dues)
                </ThemedText>
              </View>
            ))}

          {waitsFor.length > 0 ? (
            <ThemedText style={[affordStyles.body, { color: colors.text }]}>
              {`Waits for: ${waitsFor.map((free) => `${free.name} (ends ${monthLabel(free.last_month)})`).join(', ')}`}
            </ThemedText>
          ) : null}

          {pauses.length > 0 && result.ladder.last_option.needed ? (
            <View
              testID="afford-plan-paused"
              style={[
                styles.amber,
                { backgroundColor: colors.warningSurface, borderColor: colors.warningBorder },
              ]}>
              <MaterialCommunityIcons
                name="shield-alert-outline"
                size={16}
                color={colors.warning}
              />
              <ThemedText style={[affordStyles.small, styles.flex, { color: colors.text }]}>
                {`Investing paused for ${months} month${months === 1 ? '' : 's'}${
                  pauseEnds ? ` · back on from ${monthLabel(pauseEnds)}` : ''
                }`}
              </ThemedText>
            </View>
          ) : (
            <View style={affordStyles.row}>
              <MaterialCommunityIcons name="check" size={16} color={colors.positive} />
              <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                Investments: untouched
              </ThemedText>
            </View>
          )}
        </AffordCard>

        <ThemedText tone="muted" style={affordStyles.small}>
          Based on what you logged. Budgets and their alerts carry the plan from here.
        </ThemedText>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: bottomInset, borderTopColor: colors.border }]}>
        {writes.length > 0 && !budgetsSet ? (
          <Button
            testID="afford-set-budgets"
            label={writes.length === 1 ? 'Set this budget' : 'Set these budgets'}
            loading={saving}
            onPress={() => void setTheseBudgets()}
            variant={pay.mode === 'emi' || saveUp ? 'outline' : 'primary'}
            height={48}
          />
        ) : null}
        {budgetsSet ? (
          <View style={[affordStyles.row, styles.center]}>
            <MaterialCommunityIcons name="check-circle" size={18} color={colors.positive} />
            <ThemedText style={[affordStyles.body, { color: colors.text }]}>Budgets set</ThemedText>
          </View>
        ) : null}
        {pay.mode === 'emi' && emiAdded ? (
          <View testID="afford-emi-added" style={[affordStyles.row, styles.center]}>
            <MaterialCommunityIcons name="check-circle" size={18} color={colors.positive} />
            <ThemedText style={[affordStyles.body, { color: colors.text }]}>EMI added</ThemedText>
          </View>
        ) : null}
        {pay.mode === 'emi' && !emiAdded ? (
          <Button
            testID="afford-add-emi"
            label="Add the EMI"
            icon="calendar-plus"
            onPress={addEmi}
          />
        ) : null}
        {saveUp ? (
          <Button
            testID="afford-start-goal"
            label="Start a goal"
            icon="piggy-bank-outline"
            onPress={() => setGoalOpen(true)}
          />
        ) : null}
      </View>

      <GoalFormSheet
        visible={goalOpen}
        starter={goalStarter}
        onClose={() => setGoalOpen(false)}
        onSave={startGoal}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 14 },
  headline: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  rule: { borderTopWidth: 1, borderStyle: 'dashed' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700', textTransform: 'uppercase' },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  lineName: { flexGrow: 1 },
  amber: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  center: { justifyContent: 'center' },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});

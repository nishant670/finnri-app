import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { PickerSheet } from '@/components/ui/PickerSheet';
import { PressableView } from '@/components/ui/PressableView';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  GOAL_KINDS,
  GOAL_NAME_MAX,
  describeGoalPlan,
  goalKindEmoji,
  goalMonthLabel,
  monthKey,
  type Goal,
  type GoalInput,
  type GoalKind,
} from '@/lib/goals';

type GoalFormSheetProps = {
  visible: boolean;
  /** The goal being edited; absent for a new one. */
  goal?: Goal | null;
  /**
   * A starter chip's prefill for a new goal. "Can I afford it?" (B6) also
   * fills the target and the month, or the amount a month.
   */
  starter?: {
    kind: GoalKind;
    name: string;
    target?: number | null;
    /** `YYYY-MM`. */
    month?: string | null;
    monthly?: number | null;
  } | null;
  onClose: () => void;
  onSave: (input: GoalInput) => Promise<void>;
};

type PlanMode = 'month' | 'monthly';

const SHEET_CHROME = 140;
const MAX_BODY = 640;

const readAmount = (value: string) => {
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

const amountText = (value: number | null | undefined) => (value ? String(value) : '');

/**
 * Makes or edits a goal: what it is for, how much, and either a month to get
 * there by or an amount a month. The monthly amount shows live as the user
 * types ("₹3,00,000 by Dec 2027 = ₹25,000 a month") — the whole idea in one
 * line. No AI: this form is free.
 */
export function GoalFormSheet({ visible, goal, starter, onClose, onSave }: GoalFormSheetProps) {
  const { colors } = useThemeTokens();
  const { height: windowHeight } = useWindowDimensions();
  const { top: safeTop } = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset(visible);
  const bodyHeight = Math.max(
    200,
    Math.min(MAX_BODY, windowHeight - keyboardInset - safeTop - SHEET_CHROME)
  );
  const { pickDate } = useDatePicker();

  const [name, setName] = useState('');
  const [kind, setKind] = useState<GoalKind>('other');
  const [target, setTarget] = useState('');
  const [planMode, setPlanMode] = useState<PlanMode>('month');
  const [targetMonth, setTargetMonth] = useState<string | null>(null);
  const [monthly, setMonthly] = useState('');
  const [starting, setStarting] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(goal?.name ?? starter?.name ?? '');
    setKind(goal?.kind ?? starter?.kind ?? 'other');
    setTarget(amountText(goal ? goal.target_amount : starter?.target));
    // An emergency fund has no date; most other goals do.
    const startsMonthly = goal
      ? !goal.target_date
      : starter?.month
        ? false
        : Boolean(starter?.monthly) || (starter?.kind ?? 'other') === 'emergency';
    setPlanMode(startsMonthly ? 'monthly' : 'month');
    setTargetMonth(goal ? (goal.target_date ? goal.target_date.slice(0, 7) : null) : (starter?.month ?? null));
    setMonthly(amountText(goal ? goal.monthly_amount : starter?.monthly));
    setStarting(amountText(goal?.starting_amount));
    setError(null);
  }, [goal, starter, visible]);

  const targetValue = readAmount(target);
  const monthlyValue = readAmount(monthly);
  const startingValue = readAmount(starting) ?? 0;
  const today = useMemo(() => new Date(), []);
  const thisMonth = monthKey(today);

  const plan = describeGoalPlan(
    {
      target: targetValue ?? 0,
      // Editing: what is already set aside counts, up to the 1st of this
      // month, as the server fixes this month's amount.
      saved: goal
        ? Math.max(
            0,
            goal.progress.saved -
              goal.starting_amount -
              Math.max(0, goal.progress.month_set_aside) +
              startingValue
          )
        : startingValue,
      targetMonth: planMode === 'month' ? targetMonth : null,
      monthly: planMode === 'monthly' ? monthlyValue : null,
    },
    today
  );

  const problem = (() => {
    if (!name.trim()) return null;
    if (!(targetValue && targetValue > 0)) return null;
    if (planMode === 'month' && !targetMonth) return null;
    if (planMode === 'monthly' && !(monthlyValue && monthlyValue > 0)) return null;
    if (planMode === 'monthly' && monthlyValue && monthlyValue > targetValue) {
      return 'The monthly amount is more than the whole goal.';
    }
    // A goal kept past its month can still be renamed; a new month can't be past.
    const keptMonth = goal?.target_date ? goal.target_date.slice(0, 7) : null;
    if (
      planMode === 'month' &&
      targetMonth &&
      targetMonth < thisMonth &&
      targetMonth !== keptMonth
    ) {
      return 'Pick this month or later.';
    }
    return '';
  })();
  const canSave = problem === '' && !saving;

  const pickMonth = async () => {
    const selected = await pickDate({
      title: 'Reach it by',
      value: targetMonth ? new Date(`${targetMonth}-15T12:00:00`) : null,
      minimumDate: today,
    });
    if (selected) setTargetMonth(monthKey(selected));
  };

  const handleSave = async () => {
    if (!canSave || !targetValue) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        name: name.trim(),
        kind,
        emoji: goalKindEmoji(kind),
        target_amount: targetValue,
        target_date: planMode === 'month' ? targetMonth : null,
        monthly_amount: planMode === 'monthly' ? monthlyValue : null,
        starting_amount: startingValue,
      });
    } catch (saveError) {
      setError(getFriendlyErrorMessage(saveError, 'Unable to save this goal.'));
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = [
    styles.input,
    { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.card },
  ];

  return (
    <PickerSheet
      visible={visible}
      title={goal ? 'Edit goal' : 'New goal'}
      onClose={onClose}
      avoidKeyboard
      maxBodyHeight={bodyHeight}>
      <View style={styles.body}>
        <TextInput
          testID="goal-form-name"
          accessibilityLabel="Goal name"
          value={name}
          maxLength={GOAL_NAME_MAX}
          onChangeText={setName}
          placeholder="Goa trip, emergency fund…"
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          style={inputStyle}
        />

        <View
          style={styles.chips}
          accessibilityRole="radiogroup"
          accessibilityLabel="What it is for">
          {GOAL_KINDS.map((item) => {
            const selected = item.kind === kind;
            return (
              <PressableView
                key={item.kind}
                testID={`goal-kind-${item.kind}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={item.label}
                onPress={() => setKind(item.kind)}
                style={[
                  styles.chip,
                  { borderColor: selected ? colors.selectedBorder : colors.border },
                  selected && { backgroundColor: colors.selectedFill },
                ]}
                pressedStyle={styles.pressed}>
                <ThemedText style={[styles.chipText, { color: colors.text }]}>
                  {item.emoji} {item.label}
                </ThemedText>
              </PressableView>
            );
          })}
        </View>

        <TextInput
          testID="goal-form-target"
          accessibilityLabel="Target amount"
          value={target}
          keyboardType="decimal-pad"
          onChangeText={setTarget}
          placeholder="How much? ₹"
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          style={inputStyle}
        />

        <View
          style={[styles.segment, { borderColor: colors.border, backgroundColor: colors.card }]}
          accessibilityRole="radiogroup"
          accessibilityLabel="Plan">
          {(
            [
              ['month', 'By a month'],
              ['monthly', 'A monthly amount'],
            ] as const
          ).map(([value, label]) => {
            const selected = planMode === value;
            return (
              <PressableView
                key={value}
                testID={`goal-plan-${value}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setPlanMode(value)}
                style={[styles.segmentItem, selected && { backgroundColor: colors.selectedFill }]}
                pressedStyle={styles.pressed}>
                <ThemedText
                  style={[
                    styles.segmentText,
                    { color: colors.text },
                    selected && styles.segmentTextSelected,
                  ]}>
                  {label}
                </ThemedText>
              </PressableView>
            );
          })}
        </View>

        {planMode === 'month' ? (
          <PressableView
            testID="goal-form-month"
            accessibilityRole="button"
            accessibilityLabel={`Reach it by, ${targetMonth ? goalMonthLabel(targetMonth) : 'not set'}`}
            onPress={() => void pickMonth()}
            style={[styles.row, { borderColor: colors.borderStrong, backgroundColor: colors.card }]}
            pressedStyle={styles.pressed}>
            <ThemedText style={[styles.rowLabel, { color: colors.text }]}>Reach it by</ThemedText>
            <ThemedText tone={targetMonth ? 'default' : 'muted'} style={styles.rowValue}>
              {targetMonth ? goalMonthLabel(targetMonth) : 'Pick a month'}
            </ThemedText>
            <MaterialCommunityIcons name="calendar-month-outline" size={18} color={colors.muted} />
          </PressableView>
        ) : (
          <TextInput
            testID="goal-form-monthly"
            accessibilityLabel="Monthly amount"
            value={monthly}
            keyboardType="decimal-pad"
            onChangeText={setMonthly}
            placeholder="Set aside each month ₹"
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            style={inputStyle}
          />
        )}

        <TextInput
          testID="goal-form-starting"
          accessibilityLabel="Already have"
          value={starting}
          keyboardType="decimal-pad"
          onChangeText={setStarting}
          placeholder="Already have for it? ₹ (optional)"
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          style={inputStyle}
        />

        {plan ? (
          <View style={[styles.plan, { backgroundColor: colors.selectedFill }]}>
            <ThemedText testID="goal-form-plan" style={[styles.planText, { color: colors.text }]}>
              {plan}
            </ThemedText>
          </View>
        ) : null}
        {problem ? (
          <ThemedText tone="negative" style={styles.small}>
            {problem}
          </ThemedText>
        ) : null}
        {error ? (
          <ThemedText tone="negative" style={styles.small}>
            {error}
          </ThemedText>
        ) : null}

        <Button
          testID="goal-form-save"
          label={goal ? 'Save' : 'Create goal'}
          height={50}
          loading={saving}
          disabled={!canSave}
          onPress={handleSave}
        />
      </View>
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 12,
    paddingBottom: 8,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    lineHeight: 18,
  },
  segment: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  segmentItem: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 14,
    lineHeight: 18,
  },
  segmentTextSelected: {
    fontWeight: '700',
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  rowLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  rowValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 15,
    lineHeight: 20,
  },
  plan: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  planText: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
  },
  small: {
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.7,
  },
});

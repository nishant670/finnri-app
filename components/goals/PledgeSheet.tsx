import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { PickerSheet } from '@/components/ui/PickerSheet';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { createPledge, goalLabel, pinnedGoal, useGoals } from '@/lib/goals';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';

export type PledgeRequest = {
  category: string;
  /** The category's usual month: the budget starts from here. */
  usual: number;
  suggested: number;
  /** The goal the leak was sized against, if any. */
  goalId: number | null;
};

type PledgeSheetProps = {
  request: PledgeRequest | null;
  onClose: () => void;
  /** After the pledge is saved; the caller marks the finding done. */
  onPledged: (goalId: number) => void;
};

const readAmount = (value: string) => {
  const parsed = Number(value.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * "Pledge ₹X a month" (B4b, P2): cut a category by an amount the user picks,
 * for a goal. Finnri turns it into that category's monthly budget at the usual
 * less the pledge, so the existing budget alerts do the reminding. The amount
 * starts at the gap to the usual; it is the user's number, not advice.
 */
export function PledgeSheet({ request, onClose, onPledged }: PledgeSheetProps) {
  const { colors } = useThemeTokens();
  const bottomInset = useBottomInset(8);
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  const [amount, setAmount] = useState('');
  const [goalId, setGoalId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choices = goals.filter((goal) => goal.status === 'active' || goal.status === 'paused');

  useEffect(() => {
    if (!request) return;
    // Fresh: a goal made since the list was read must be offered.
    if (token) void loadGoals(token, { force: true }).catch(() => undefined);
    setAmount(request.suggested > 0 ? String(Math.round(request.suggested)) : '');
    setGoalId(request.goalId);
    setError(null);
  }, [loadGoals, request, token]);

  // Only a goal the user can see and pick: the one the leak named, else the
  // pinned one, else the first. A done or archived goal is never preselected.
  useEffect(() => {
    if (!request || choices.length === 0) return;
    if (goalId != null && choices.some((goal) => goal.id === goalId)) return;
    const pinned = pinnedGoal(choices);
    setGoalId(pinned?.id ?? choices[0].id);
  }, [choices, goalId, request]);

  const value = readAmount(amount);
  const usual = request?.usual ?? 0;
  const limit = Math.max(0, Math.round(usual - value));
  const problem =
    value <= 0
      ? null
      : usual > 0 && value >= usual
        ? `That's all of your usual ${formatMoney(usual)}. Pledge less than that.`
        : '';
  const canSave =
    problem === '' && goalId != null && choices.some((goal) => goal.id === goalId) && !saving;

  const save = async () => {
    if (!request || !token || goalId == null || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      await createPledge(token, goalId, {
        category: request.category,
        pledge_amount: value,
        ...(request.usual > 0 ? { usual: request.usual } : {}),
      });
      haptics.saved();
      onPledged(goalId);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'Unable to make this pledge.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PickerSheet
      visible={request != null}
      title={request ? `Spend less on ${request.category}` : 'Pledge'}
      // Not while saving: the budget would be made and the leak left on offer.
      onClose={() => {
        if (!saving) onClose();
      }}
      avoidKeyboard>
      <View style={[styles.body, { paddingBottom: bottomInset }]}>
        <ThemedText tone="muted" style={styles.small}>
          You usually spend {formatMoney(usual)} a month on {request?.category}. Based on what you
          logged.
        </ThemedText>
        <TextInput
          testID="pledge-amount"
          accessibilityLabel="Pledge a month"
          value={amount}
          keyboardType="decimal-pad"
          onChangeText={setAmount}
          placeholder="Cut by ₹ a month"
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          style={[
            styles.input,
            { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.card },
          ]}
        />

        {choices.length > 0 ? (
          <View
            style={styles.chips}
            accessibilityRole="radiogroup"
            accessibilityLabel="For which goal">
            {choices.map((goal) => {
              const selected = goal.id === goalId;
              return (
                <PressableView
                  key={goal.id}
                  testID={`pledge-goal-${goal.id}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setGoalId(goal.id)}
                  pressedStyle={styles.pressed}
                  style={[
                    styles.chip,
                    { borderColor: selected ? colors.selectedBorder : colors.border },
                    selected && { backgroundColor: colors.selectedFill },
                  ]}>
                  <ThemedText style={[styles.chipText, { color: colors.text }]}>
                    For {goalLabel(goal)}
                  </ThemedText>
                </PressableView>
              );
            })}
          </View>
        ) : (
          <ThemedText tone="muted" style={styles.small}>
            Make a goal first (Money → Goals), so the pledge has something to save towards.
          </ThemedText>
        )}

        {value > 0 && problem === '' && request ? (
          <View style={[styles.plan, { backgroundColor: colors.selectedFill }]}>
            <ThemedText testID="pledge-plan" style={[styles.planText, { color: colors.text }]}>
              {request.category} budget: {formatMoney(limit)} a month
            </ThemedText>
            <ThemedText tone="muted" style={styles.small}>
              Finnri tells you at 80% and when it’s over. What you don’t spend, you can set aside.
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
          testID="pledge-save"
          label={value > 0 ? `Pledge ${formatMoney(value)} a month` : 'Pledge'}
          height={50}
          loading={saving}
          disabled={!canSave}
          onPress={() => void save()}
        />
      </View>
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 12,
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
  plan: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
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

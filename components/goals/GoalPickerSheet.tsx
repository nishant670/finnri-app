import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PickerOptionList, PickerSheet } from '@/components/ui/PickerSheet';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney } from '@/lib/money';
import { goalAcceptsSetAside, goalLabel, useGoals } from '@/lib/goals';

type GoalPickerSheetProps = {
  visible: boolean;
  selectedId: number | null | undefined;
  title?: string;
  onClose: () => void;
  onSelect: (goalId: number | null) => void;
};

const NONE = 'none';

/**
 * Chooses the savings goal a set-aside, a take-out or an investment counts
 * towards. Goals are made on the Goals screen, not here: a goal needs an
 * amount and a month, which is more than a picker should ask.
 */
export function GoalPickerSheet({
  visible,
  selectedId,
  title = 'Goal',
  onClose,
  onSelect,
}: GoalPickerSheetProps) {
  const { colors } = useThemeTokens();
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);

  useEffect(() => {
    if (visible && token) void loadGoals(token);
  }, [loadGoals, token, visible]);

  // The goal already chosen stays listed even if it is done or archived.
  const choices = goals.filter((goal) => goalAcceptsSetAside(goal) || goal.id === selectedId);

  return (
    <PickerSheet visible={visible} title={title} onClose={onClose}>
      <PickerOptionList
        accessibilityLabel={title}
        options={[
          { key: NONE, label: 'No goal', icon: 'close-circle-outline', testID: 'goal-option-none' },
          ...choices.map((goal) => ({
            key: String(goal.id),
            label: goalLabel(goal),
            caption: `${formatMoney(goal.progress.saved)} of ${formatMoney(goal.target_amount)}`,
            testID: `goal-option-${goal.id}`,
          })),
        ]}
        selectedKey={selectedId != null ? String(selectedId) : NONE}
        onSelect={(key) => onSelect(key === NONE ? null : Number(key))}
      />
      {choices.length === 0 ? (
        <ThemedText style={[styles.empty, { color: colors.muted }]}>
          No goals yet. Make one from Money → Goals.
        </ThemedText>
      ) : null}
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  empty: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
    textAlign: 'center',
  },
});

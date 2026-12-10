import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { View } from 'react-native';

import { GoalPickerSheet } from '@/components/goals/GoalPickerSheet';
import { DateRow } from '@/components/money/subscriptions/DateRow';
import { InputRow, RECURRING_LABEL_WIDTH, RowsCard } from '@/components/money/subscriptions/FormRows';
import { LabelRow } from '@/components/ui/LabelRow';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { goalLabel, useGoals } from '@/lib/goals';
import { sanitizeAmount } from '@/lib/subscription-form';

type SubscriptionInvestmentFieldsProps = {
  openStartDatePicker: () => void;
  platform: string;
  setPlatform: Dispatch<SetStateAction<string>>;
  setStepUpPct: Dispatch<SetStateAction<string>>;
  startDate: string;
  stepUpPct: string;
  /** The savings goal each instalment counts towards (B2, D4). */
  goalId: number | null;
  setGoalId: Dispatch<SetStateAction<number | null>>;
};

/** Under "Investment details": where it is held, when it began, and its yearly step-up, as rows. */
export function SubscriptionInvestmentFields({
  openStartDatePicker,
  platform,
  setPlatform,
  setStepUpPct,
  startDate,
  stepUpPct,
  goalId,
  setGoalId,
}: SubscriptionInvestmentFieldsProps) {
  const { colors } = useThemeTokens();
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  const token = useAuthStore((state) => state.token);
  const [pickingGoal, setPickingGoal] = useState(false);
  // A linked goal needs its name before the picker is ever opened.
  useEffect(() => {
    if (token && goalId != null) void loadGoals(token);
  }, [goalId, loadGoals, token]);
  const goal = goalId != null ? goals.find((item) => item.id === goalId) : undefined;
  return (
    <View testID="recurring-investment-fields">
      <RowsCard>
        <InputRow
          label="Platform"
          accessibilityLabel="Fund or platform"
          value={platform}
          onChangeText={setPlatform}
          placeholder="Zerodha Coin, Groww, Post office"
        />
        <DateRow label="Started on" value={startDate} onPress={openStartDatePicker} divider />
        <InputRow
          label="Step-up"
          accessibilityLabel="Yearly step-up %"
          value={stepUpPct}
          onChangeText={(value) => setStepUpPct(sanitizeAmount(value))}
          keyboardType="decimal-pad"
          suffix="% a year"
          placeholder="10"
          divider
        />
        <LabelRow
          testID="recurring-goal-picker"
          label="Goal"
          value={goal ? goalLabel(goal) : goalId != null ? 'Goal' : 'None'}
          icon="piggy-bank-outline"
          iconColor={goalId != null ? colors.text : colors.muted}
          valueMuted={goalId == null}
          divider
          labelWidth={RECURRING_LABEL_WIDTH}
          accessibilityLabel="Savings goal"
          onPress={() => setPickingGoal(true)}
        />
      </RowsCard>
      <GoalPickerSheet
        visible={pickingGoal}
        selectedId={goalId}
        title="Counts towards"
        onClose={() => setPickingGoal(false)}
        onSelect={(next) => {
          setGoalId(next);
          setPickingGoal(false);
        }}
      />
    </View>
  );
}

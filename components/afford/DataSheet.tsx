import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { PickerSheet } from '@/components/ui/PickerSheet';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  leftOutReasonLabel,
  monthLabel,
  readAmountInput,
  type AffordBaseline,
  type AffordBaselineInput,
} from '@/lib/afford';
import { formatMoney } from '@/lib/money';

import { affordStyles } from './afford-ui';

const INCOME_SOURCE: Record<AffordBaseline['income_source'], string> = {
  recurring: 'From your recurring income',
  logged: 'The usual of the income you logged',
  override: 'The figure you gave',
  none: 'No income logged yet',
};

/**
 * "Based on what you logged": the months used, each with a toggle (thin and
 * one-off months show off, with why), and the income with where it came
 * from, editable. Edits apply to this check only; nothing is stored.
 */
export function DataSheet({
  visible,
  onClose,
  baseline,
  income,
  input,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  baseline: AffordBaseline;
  income: number;
  input: AffordBaselineInput;
  onChange: (patch: Partial<AffordBaselineInput>) => void;
}) {
  const { colors } = useThemeTokens();
  const [incomeText, setIncomeText] = useState('');
  useEffect(() => {
    if (visible) setIncomeText(income > 0 ? String(Math.round(income)) : '');
  }, [income, visible]);

  const toggle = (month: string, on: boolean) => {
    const exclude = input.exclude_months.filter((item) => item !== month);
    const include = input.include_months.filter((item) => item !== month);
    onChange(
      on
        ? { include_months: [...include, month], exclude_months: exclude }
        : { include_months: include, exclude_months: [...exclude, month] }
    );
  };

  const months =
    baseline.available.length > 0
      ? baseline.available
      : baseline.months.map((month) => ({ month, used: true, reason: null }));

  return (
    <PickerSheet visible={visible} title="Based on what you logged" onClose={onClose} avoidKeyboard>
      <View style={styles.body}>
        <ThemedText style={[affordStyles.sectionTitle, { color: colors.text }]}>
          Months used
        </ThemedText>
        {months.map((item) => (
          <View key={item.month} style={styles.row}>
            <View style={styles.rowText}>
              <ThemedText style={[affordStyles.body, { color: colors.text }]}>
                {monthLabel(item.month, new Date(), true)}
              </ThemedText>
              {!item.used && item.reason ? (
                <ThemedText tone="muted" style={affordStyles.small}>
                  {leftOutReasonLabel(item.reason)}
                </ThemedText>
              ) : null}
            </View>
            <HapticSwitch
              testID={`data-month-${item.month}`}
              accessibilityLabel={`Use ${monthLabel(item.month, new Date(), true)}`}
              value={item.used}
              onValueChange={(on) => toggle(item.month, on)}
            />
          </View>
        ))}

        <ThemedText style={[affordStyles.sectionTitle, { color: colors.text }]}>Income</ThemedText>
        <ThemedText tone="muted" style={affordStyles.small}>
          {`${formatMoney(income)} a month · ${INCOME_SOURCE[baseline.income_source]}`}
        </ThemedText>
        <View style={styles.row}>
          <TextInput
            testID="data-income"
            accessibilityLabel="Monthly take-home"
            value={incomeText}
            onChangeText={setIncomeText}
            keyboardType="number-pad"
            placeholder="Monthly take-home"
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong }]}
          />
          <Button
            testID="data-income-apply"
            variant="outline"
            height={40}
            label="Use this"
            onPress={() => {
              const value = readAmountInput(incomeText);
              if (value && value > 0) onChange({ income_override: value });
            }}
          />
        </View>
        {input.income_override != null ? (
          <Button
            testID="data-income-clear"
            variant="outline"
            height={36}
            label="Use what I logged"
            onPress={() => onChange({ income_override: null })}
          />
        ) : null}

        {baseline.meal_card > 0 ? (
          <ThemedText tone="muted" style={affordStyles.small}>
            {`${formatMoney(baseline.meal_card)} of food is covered by your meal card.`}
          </ThemedText>
        ) : null}
        {baseline.paid_for_others > 0 ? (
          <ThemedText tone="muted" style={affordStyles.small}>
            {`Includes ${formatMoney(baseline.paid_for_others)} you paid for others.`}
          </ThemedText>
        ) : null}
        <ThemedText tone="muted" style={affordStyles.small}>
          These changes apply to this check only.
        </ThemedText>
      </View>
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowText: { flex: 1, gap: 2 },
  input: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
});

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AffordChip, MonthStepper, affordStyles } from '@/components/afford/afford-ui';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { Segments } from '@/components/ui/Segments';
import { CURRENCY_SYMBOL } from '@/constants/Currency';
import { useAffordStore } from '@/hooks/use-afford-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  AFFORD_KINDS,
  addMonths,
  defaultAffordForm,
  emiCompareLine,
  monthOf,
  readAmountInput,
  saveUpLine,
  validateAffordForm,
  type AffordForm,
  type AffordFormErrors,
  type AffordPayMode,
} from '@/lib/afford';
import { haptics } from '@/lib/haptics';
import { formatAmountEntry } from '@/lib/money';

const PAY_OPTIONS: { key: AffordPayMode; label: string; testID: string }[] = [
  { key: 'emi', label: 'EMI', testID: 'afford-pay-emi' },
  { key: 'full', label: 'Pay in full', testID: 'afford-pay-full' },
  { key: 'save_up', label: 'Save up first', testID: 'afford-pay-save_up' },
];

/** Grouped as typed: 265000 shows as 2,65,000. */
const groupedEntry = (raw: string) =>
  raw ? formatAmountEntry(raw).slice(CURRENCY_SYMBOL.length) : '';
const digitsOnly = (text: string) => text.replace(/[^\d]/g, '');

/**
 * Screen A of "Can I afford it?": what, how much, how it will be paid.
 * Free and rules-only; "Check my month" posts it and opens the money bar.
 */
export default function PlanPurchaseScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const bottomInset = useBottomInset(16);
  const begin = useAffordStore((state) => state.begin);
  const today = useMemo(() => new Date(), []);
  const thisMonth = monthOf(today);
  const [form, setForm] = useState<AffordForm>(() => defaultAffordForm(today));
  const [errors, setErrors] = useState<AffordFormErrors>({});
  const update = (patch: Partial<AffordForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrors({});
  };

  const price = readAmountInput(form.price);
  const compare =
    form.mode === 'emi'
      ? emiCompareLine(readAmountInput(form.emiMonthly), Number(form.emiMonths) || 0, price)
      : form.mode === 'save_up'
        ? saveUpLine(form, price, today)
        : '';

  // A second tap in the same frame must not start (and push) a second check.
  const checking = useRef(false);
  // Free again when the user comes back here to edit.
  useFocusEffect(
    useCallback(() => {
      checking.current = false;
    }, [])
  );
  const check = () => {
    if (checking.current) return;
    const { errors: found, item, pay } = validateAffordForm(form, today);
    setErrors(found);
    if (!item || !pay) {
      haptics.rejected();
      return;
    }
    checking.current = true;
    begin(item, pay);
    router.push('/plan-purchase/month');
  };

  const inputStyle = [
    styles.input,
    { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.card },
  ];

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenHeader title="Can I afford it?" onBack={() => router.back()} />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}>
          <ThemedText style={[affordStyles.sectionTitle, { color: colors.text }]}>
            What are you buying?
          </ThemedText>
          <View
            style={affordStyles.chips}
            accessibilityRole="radiogroup"
            accessibilityLabel="What it is">
            {AFFORD_KINDS.map((kind) => (
              <AffordChip
                key={kind.kind}
                testID={`afford-kind-${kind.kind}`}
                icon={kind.icon}
                label={kind.label}
                selected={form.kind === kind.kind}
                onPress={() => {
                  haptics.select();
                  const known = AFFORD_KINDS.some((item) => item.name === form.name.trim());
                  // The kind fills the name only while the user has not typed their own.
                  update({
                    kind: kind.kind,
                    ...(known || !form.name.trim() ? { name: kind.name } : {}),
                  });
                }}
              />
            ))}
          </View>

          <Field label="Name" error={errors.name}>
            <TextInput
              testID="afford-name"
              accessibilityLabel="Name"
              value={form.name}
              onChangeText={(name) => update({ name })}
              placeholder="MacBook, Activa, Goa trip…"
              placeholderTextColor={colors.muted}
              selectionColor={colors.accent}
              maxLength={60}
              style={inputStyle}
            />
          </Field>

          <Field label="Price" error={errors.price}>
            <AmountInput
              testID="afford-price"
              label="Price"
              value={form.price}
              onChange={(value) => update({ price: value })}
            />
          </Field>

          <ThemedText style={[affordStyles.sectionTitle, { color: colors.text }]}>
            How will you pay?
          </ThemedText>
          <Segments
            active={form.mode}
            options={PAY_OPTIONS}
            onChange={(mode) => update({ mode })}
          />

          {form.mode === 'emi' ? (
            <>
              <View style={styles.pair}>
                <View style={styles.flex}>
                  <Field label="EMI a month" error={errors.monthly}>
                    <AmountInput
                      testID="afford-emi-monthly"
                      label="EMI a month"
                      value={form.emiMonthly}
                      onChange={(value) => update({ emiMonthly: value })}
                    />
                  </Field>
                </View>
                <View style={styles.months}>
                  <Field label="Months" error={errors.months}>
                    <TextInput
                      testID="afford-emi-months"
                      accessibilityLabel="Months"
                      value={form.emiMonths}
                      onChangeText={(text) => update({ emiMonths: digitsOnly(text).slice(0, 3) })}
                      keyboardType="number-pad"
                      placeholder="Months"
                      placeholderTextColor={colors.muted}
                      selectionColor={colors.accent}
                      style={inputStyle}
                    />
                  </Field>
                </View>
              </View>
              {/* The EMI total against the price, live: interest shows here. */}
              {compare ? (
                <ThemedText
                  testID="afford-compare"
                  style={[affordStyles.body, { color: colors.text }]}>
                  {compare}
                </ThemedText>
              ) : null}
              <Field label="Starts" error={errors.start}>
                <MonthStepper
                  testID="afford-emi-start"
                  label="Starts"
                  value={form.emiStart}
                  min={thisMonth}
                  onChange={(emiStart) => update({ emiStart })}
                />
              </Field>
            </>
          ) : null}

          {form.mode === 'full' ? (
            <Field label="When" error={errors.start}>
              <View style={affordStyles.chips}>
                <AffordChip
                  testID="afford-full-now"
                  label="Now"
                  selected={form.fullMonth === thisMonth}
                  onPress={() => update({ fullMonth: thisMonth })}
                />
                <AffordChip
                  testID="afford-full-later"
                  label="Later"
                  selected={form.fullMonth !== thisMonth}
                  onPress={() =>
                    update({
                      fullMonth:
                        form.fullMonth === thisMonth ? addMonths(thisMonth, 1) : form.fullMonth,
                    })
                  }
                />
              </View>
              {form.fullMonth !== thisMonth ? (
                <MonthStepper
                  testID="afford-full-month"
                  label="Pay in"
                  value={form.fullMonth}
                  min={addMonths(thisMonth, 1)}
                  onChange={(fullMonth) => update({ fullMonth })}
                />
              ) : null}
            </Field>
          ) : null}

          {form.mode === 'save_up' ? (
            <>
              <Segments
                active={form.saveHow}
                options={[
                  { key: 'by', label: 'By a month', testID: 'afford-save-by' },
                  { key: 'monthly', label: 'An amount a month', testID: 'afford-save-monthly' },
                ]}
                onChange={(saveHow) => update({ saveHow })}
              />
              {form.saveHow === 'by' ? (
                <Field label="By" error={errors.by}>
                  <MonthStepper
                    testID="afford-save-by-month"
                    label="By"
                    value={form.saveBy}
                    min={addMonths(thisMonth, 1)}
                    onChange={(saveBy) => update({ saveBy })}
                  />
                </Field>
              ) : (
                <Field label="A month" error={errors.monthly}>
                  <AmountInput
                    testID="afford-save-amount"
                    label="Amount a month"
                    value={form.saveMonthly}
                    onChange={(value) => update({ saveMonthly: value })}
                  />
                </Field>
              )}
            </>
          ) : null}

          {form.mode === 'save_up' && compare ? (
            <ThemedText testID="afford-compare" style={[affordStyles.body, { color: colors.text }]}>
              {compare}
            </ThemedText>
          ) : null}
          <ThemedText tone="muted" style={affordStyles.small}>
            Free. Based on what you logged in the last few months.
          </ThemedText>
        </ScrollView>
        <View
          style={[styles.footer, { paddingBottom: bottomInset, borderTopColor: colors.border }]}>
          <Button testID="afford-check" label="Check my month" onPress={check} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.field}>
      <ThemedText tone="muted" style={affordStyles.small}>
        {label}
      </ThemedText>
      {children}
      {error ? (
        <ThemedText
          testID={`afford-error-${label}`}
          style={[affordStyles.small, { color: colors.negative }]}>
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

function AmountInput({
  value,
  onChange,
  testID,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  testID: string;
  label: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <View
      style={[styles.amount, { borderColor: colors.borderStrong, backgroundColor: colors.card }]}>
      <ThemedText style={[styles.symbol, { color: colors.muted }]}>{CURRENCY_SYMBOL}</ThemedText>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={groupedEntry(value)}
        onChangeText={(text) => onChange(digitsOnly(text).slice(0, 10))}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        style={[styles.amountInput, { color: colors.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 14 },
  field: { gap: 6 },
  input: { height: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  amount: {
    height: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  symbol: { fontSize: 16, lineHeight: 22 },
  amountInput: { flex: 1, fontSize: 18, fontWeight: '600', height: '100%' },
  pair: { flexDirection: 'row', gap: 12 },
  months: { width: 96 },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});

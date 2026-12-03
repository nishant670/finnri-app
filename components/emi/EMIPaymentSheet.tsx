import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, View } from 'react-native';

import { DirectionChip } from '@/components/split/primitives/SplitPrimitives';
import { SheetInput, SheetLabel } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { PressableView } from '@/components/ui/PressableView';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { Fonts } from '@/constants/theme';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { dueOpenAmount, type EMIDuePaymentInput, type EMIPayerDue } from '@/lib/emi-payer';
import { haptics } from '@/lib/haptics';
import { toKeypadValue } from '@/lib/money';
import { SETTLEMENT_PAYMENT_MODES, type SettlementPaymentMode } from '@/lib/splits';
import { parseAmountInput } from '@/lib/statement-dates';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * "I've paid" for the friend and "Mark received" for the plan's owner: how
 * much, and how it was paid. The same two questions a settle-up asks, because
 * it writes one.
 *
 * The amount starts on what is still open for the month, so the usual case is
 * picking a method and tapping once; a part payment is typing less.
 */
export function EMIPaymentSheet({
  due,
  side,
  otherName,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  /** The month being paid; null closes the sheet. */
  due: EMIPayerDue | null;
  /** `payer` says "I've paid"; `owner` says "Mark received". */
  side: 'payer' | 'owner';
  /** The other person's first name, for the line under the button. */
  otherName: string;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: EMIDuePaymentInput) => void;
}) {
  const theme = useThemeTokens().colors;
  const sheetBottom = useBottomInset(24);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<SettlementPaymentMode | null>(null);
  const [modeMissing, setModeMissing] = useState(false);
  // The last month shown, so the sheet keeps its words while it slides away.
  const [shown, setShown] = useState<EMIPayerDue | null>(due);

  useEffect(() => {
    if (!due) return;
    setShown(due);
    setAmount(toKeypadValue(dueOpenAmount(due)));
    setMode(null);
    setModeMissing(false);
  }, [due]);

  const value = parseAmountInput(amount);
  const title = side === 'payer' ? 'I’ve paid' : 'Mark received';

  const submit = () => {
    if (!mode) {
      // The keyboard is covering the chips the message points at.
      Keyboard.dismiss();
      haptics.rejected();
      setModeMissing(true);
      return;
    }
    if (value <= 0) return;
    onSubmit({ amount: value, payment_mode: mode });
  };

  return (
    <AnimatedBottomSheet visible={Boolean(due)} onClose={onClose} avoidKeyboard>
      <View
        testID="emi-payment-sheet"
        className="rounded-t-[28px] border px-6 pt-5"
        style={{ backgroundColor: theme.card, borderColor: theme.border, paddingBottom: sheetBottom }}>
        <View className="mb-1 flex-row items-center justify-between">
          <TText
            accessibilityRole="header"
            className="text-xl"
            style={{ fontFamily: Fonts.title, color: theme.text }}>
            {title}
          </TText>
          <SheetCloseButton onPress={onClose} />
        </View>
        <TText className="text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
          {shown?.label}
        </TText>

        {error && <ErrorBanner message={error} style={{ marginTop: 12 }} />}

        <SheetLabel>Amount</SheetLabel>
        <SheetInput
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          keyboardType="decimal-pad"
          icon="currency-inr"
        />

        <TText
          className="mb-2 mt-4 text-xs uppercase"
          style={{
            fontFamily: Fonts.title,
            color: modeMissing ? theme.negative : theme.muted,
            letterSpacing: 1.1,
          }}>
          How was it paid?
        </TText>
        <View className="flex-row flex-wrap gap-2">
          {SETTLEMENT_PAYMENT_MODES.map((option) => (
            <DirectionChip
              key={option.value}
              label={option.label}
              selected={mode === option.value}
              onPress={() => {
                setMode(option.value);
                setModeMissing(false);
              }}
              fill={false}
              invalid={modeMissing}
            />
          ))}
        </View>
        {modeMissing ? (
          <View accessibilityLiveRegion="polite" className="mt-2 flex-row items-center gap-2">
            <MaterialCommunityIcons name="alert-circle-outline" size={16} color={theme.negative} />
            <TText className="flex-1 text-sm" style={{ color: theme.negative }}>
              Select how it was paid (UPI, Cash, …).
            </TText>
          </View>
        ) : null}

        <TText className="mt-4 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
          {side === 'payer'
            ? `${otherName} is asked to confirm. A payment goes to the oldest unpaid month first.`
            : `If ${otherName} has accepted this EMI, they are asked to confirm. A payment goes to the oldest unpaid month first.`}
        </TText>

        <PressableView
          accessibilityRole="button"
          accessibilityLabel={title}
          disabled={submitting || value <= 0}
          onPress={submit}
          pressedStyle={{ opacity: 0.85 }}
          className="mt-5 h-14 items-center justify-center rounded-full"
          style={{ backgroundColor: value > 0 ? theme.accent : theme.secondary }}>
          {submitting ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <TText
              className="text-base"
              style={{ fontFamily: Fonts.title, color: value > 0 ? theme.onAccent : theme.muted }}>
              {title}
            </TText>
          )}
        </PressableView>
      </View>
    </AnimatedBottomSheet>
  );
}

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EMIPayerFields } from '@/components/statements/EMIPayerFields';
import { DateField, SheetInput, SheetLabel } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { RevealScrollView, useScrollRevealController } from '@/components/ui/RevealScrollView';
import { Segments } from '@/components/ui/Segments';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import type { EMIPlanPayerInput } from '@/lib/emi-payer';
import {
  emptyPayerDraft,
  payerDraftProblem,
  payerInputFromDraft,
  type EMIPayerDraft,
} from '@/lib/emi-payer-form';
import type { EMIPlanPayload } from '@/lib/emi-plans';
import { formatMoney } from '@/lib/money';
import { fromISODate, parseAmountInput, toISODate } from '@/lib/statement-dates';
import { previewEMISchedule } from '@/lib/emi-preview';

const TText = cssInterop(ThemedText, { className: 'style' });

const TENURE_OPTIONS = [3, 6, 9, 12, 18, 24];

/**
 * Setting up an EMI plan.
 *
 * Asks only what the bank actually tells the user — purchase amount, tenure,
 * and the rate (zero for the no-cost offers that are everywhere in India).
 * Everything else is derived, and the preview underneath shows the derived
 * figures before they commit, including the one people are surprised by: the
 * full purchase price is held against their limit from day one, not just the
 * monthly instalment.
 *
 * "Who pays this EMI?" is for a purchase a friend made on the user's card
 * (Friend's EMI). Picking Someone else hands the friend's terms to `onSubmit`
 * beside the plan; the caller creates the plan first, then adds the friend to
 * it, because the friend is attached to a plan that has to exist.
 */
export function EMIPlanFormSheet({
  visible,
  cardName,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  cardName: string;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  /** `payer` is set when a friend is paying the EMI back; `payerName` is who. */
  onSubmit: (payload: EMIPlanPayload, payer?: EMIPlanPayerInput, payerName?: string) => void;
}) {
  const theme = useThemeTokens().colors;
  const sheetBottom = useBottomInset(32);
  const insets = useSafeAreaInsets();
  const reveal = useScrollRevealController();

  const [title, setTitle] = useState('');
  const [principal, setPrincipal] = useState('');
  const [tenure, setTenure] = useState(12);
  const [rate, setRate] = useState('');
  const [purchasedOn, setPurchasedOn] = useState('');
  const { pickDate } = useDatePicker();
  const [whoPays, setWhoPays] = useState<'me' | 'friend'>('me');
  const [payerDraft, setPayerDraft] = useState<EMIPayerDraft>(emptyPayerDraft);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setPrincipal('');
    setTenure(12);
    setRate('');
    setPurchasedOn(toISODate(new Date()));
    setWhoPays('me');
    setPayerDraft(emptyPayerDraft());
  }, [visible]);

  const principalValue = parseAmountInput(principal);
  const rateValue = Number.parseFloat(rate.replace(/[^0-9.]/g, '')) || 0;

  const preview = useMemo(
    () =>
      principalValue > 0 ? previewEMISchedule(principalValue, rateValue, tenure) : null,
    [principalValue, rateValue, tenure]
  );

  const friendPays = whoPays === 'friend';
  // Shown only once a friend is picked: before that the button is simply off.
  const payerProblem = friendPays && payerDraft.friendId ? payerDraftProblem(payerDraft) : null;
  const payerReady = !friendPays || (payerDraft.friendId !== null && !payerProblem);
  const canSubmit = title.trim().length > 0 && principalValue > 0 && payerReady && !submitting;

  return (
    <AnimatedBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard
      // Below the clock when the keyboard makes it as tall as the screen.
      containerStyle={{ paddingTop: insets.top }}>
      <View
        /*
         * The sheet paints its own surface. Without it the form floated on the
         * dimmed screen behind it — the backdrop was doing all the work and the
         * fields read as though they belonged to the page underneath.
         */
        className="rounded-t-[28px] border px-6 pt-5"
        style={{
          backgroundColor: theme.card,
          borderColor: theme.border,
          paddingBottom: sheetBottom,
          // With the friend's fields open the form is taller than a phone
          // with its keyboard up, so the fields scroll and the button stays.
          flexShrink: 1,
        }}>
        <View className="mb-4 flex-row items-center justify-between">
          <TText className="text-xl" style={{ fontFamily: Fonts.title, color: theme.text }}>
            Split into EMI
          </TText>
          <Pressable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            className="h-9 w-9 items-center justify-center rounded-full"
            style={{ backgroundColor: theme.secondary }}>
            <MaterialCommunityIcons name="close" size={18} color={theme.text} />
          </Pressable>
        </View>

        <TText className="text-xs" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
          {cardName}
        </TText>

        {error && <ErrorBanner message={error} style={{ marginTop: 12 }} />}

        <RevealScrollView
          reveal={reveal}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          style={{ flexGrow: 0, flexShrink: 1 }}>
        <SheetLabel>What did you buy?</SheetLabel>
        <SheetInput
          value={title}
          onChangeText={setTitle}
          placeholder="iPhone 17"
          icon="tag-outline"
          autoFocus
        />

        <SheetLabel>Purchase amount</SheetLabel>
        <SheetInput
          value={principal}
          onChangeText={setPrincipal}
          placeholder="60,000"
          keyboardType="decimal-pad"
          icon="currency-inr"
        />

        <SheetLabel>Tenure</SheetLabel>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-1">
          <View className="flex-row gap-2 px-1">
            {TENURE_OPTIONS.map((months) => (
              <Pressable
                key={months}
                accessibilityRole="button"
                accessibilityState={{ selected: tenure === months }}
                onPress={() => setTenure(months)}
                className="rounded-full border px-4 py-2"
                style={{
                  borderColor: tenure === months ? theme.accent : theme.border,
                  backgroundColor: tenure === months ? theme.accent : theme.card,
                }}>
                <TText
                  className="text-xs"
                  style={{
                    fontFamily: Fonts.title,
                    color: tenure === months ? theme.onAccent : theme.text,
                  }}>
                  {months} mo
                </TText>
              </Pressable>
            ))}
          </View>
        </ScrollView>

        <SheetLabel>Interest rate (leave blank for no-cost)</SheetLabel>
        <SheetInput
          value={rate}
          onChangeText={setRate}
          placeholder="0"
          keyboardType="decimal-pad"
          icon="percent-outline"
        />

        <SheetLabel>Purchased on</SheetLabel>
        <DateField
          value={purchasedOn}
          onPress={async () => {
            const selected = await pickDate({
              title: 'Purchased on',
              value: fromISODate(purchasedOn),
            });
            if (selected) setPurchasedOn(toISODate(selected));
          }}
        />

        <SheetLabel>Who pays this EMI?</SheetLabel>
        <Segments
          active={whoPays}
          options={[
            { key: 'me', label: 'Me' },
            { key: 'friend', label: 'Someone else', testID: 'emi-payer-someone-else' },
          ]}
          onChange={(next) => {
            // The friend's fields open under the fold: go to them.
            if (next === 'friend') reveal.expect('payer', { align: 'top' });
            setWhoPays(next);
          }}
        />
        {friendPays ? (
          <View {...reveal.target('payer')}>
            <TText className="mt-3 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
              Each month becomes money they owe you, stays out of your spending, and Finnri reminds
              them once they accept. It’s free.
            </TText>
            <EMIPayerFields
              draft={payerDraft}
              onChange={setPayerDraft}
              cardMonthlyAmount={preview?.monthlyAmount}
            />
            {payerProblem ? (
              <TText
                className="mt-3 text-xs"
                accessibilityLiveRegion="polite"
                style={{ fontFamily: Fonts.body, color: theme.negative }}>
                {payerProblem}
              </TText>
            ) : null}
          </View>
        ) : null}

        {preview && (
          <View
            className="mt-5 rounded-[22px] px-4 py-4"
            style={{ backgroundColor: theme.secondary }}>
            <PreviewRow label="Monthly instalment" value={formatMoney(preview.monthlyAmount)} />
            {preview.totalInterest > 0 && (
              <PreviewRow label="Total interest" value={formatMoney(preview.totalInterest)} />
            )}
            <PreviewRow
              label="Total payable"
              value={formatMoney(preview.totalPayment)}
            />
            {/* The part people are caught out by: the whole purchase price is
                held against the limit immediately, not the instalment. */}
            <TText
              className="mt-3 text-[11px]"
              style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
              {formatMoney(principalValue)} of your credit limit is held from the start and comes
              back as each instalment is paid.
            </TText>
          </View>
        )}
        </RevealScrollView>

        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={() =>
            onSubmit(
              {
                title: title.trim(),
                principal: principalValue,
                annual_rate_pct: rateValue,
                tenure_months: tenure,
                purchased_on: purchasedOn,
              },
              friendPays
                ? (payerInputFromDraft(payerDraft, { cardMonthlyAmount: preview?.monthlyAmount }) ??
                    undefined)
                : undefined,
              friendPays ? payerDraft.friendName : undefined
            )
          }
          className="mt-6 h-14 items-center justify-center rounded-full"
          style={{ backgroundColor: canSubmit ? theme.accent : theme.secondary }}>
          {submitting ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <TText
              className="text-base"
              style={{ fontFamily: Fonts.title, color: canSubmit ? theme.onAccent : '#94A3B8' }}>
              Create plan
            </TText>
          )}
        </Pressable>
      </View>
    </AnimatedBottomSheet>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  const theme = useThemeTokens().colors;
  return (
    <View className="flex-row items-center justify-between py-1">
      <TText className="text-xs" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
        {label}
      </TText>
      <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
        {value}
      </TText>
    </View>
  );
}

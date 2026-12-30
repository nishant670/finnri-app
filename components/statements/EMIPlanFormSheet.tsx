import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EMILetterPicker } from '@/components/statements/EMILetterPicker';
import { EMIPayerFields } from '@/components/statements/EMIPayerFields';
import { DateField, SheetInput, SheetLabel } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { PressableView } from '@/components/ui/PressableView';
import { RevealScrollView, useScrollRevealController } from '@/components/ui/RevealScrollView';
import { Segments } from '@/components/ui/Segments';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useEMILetter } from '@/hooks/use-emi-letter';
import type { Account } from '@/lib/accounts';
import { emiMonthsVary, letterTerms, type EMILetterRead } from '@/lib/emi-letter';
import type { EMIPlanPayerInput } from '@/lib/emi-payer';
import {
  emptyPayerDraft,
  payerDraftProblem,
  payerInputFromDraft,
  type EMIPayerDraft,
} from '@/lib/emi-payer-form';
import type { EMIPlanPayload } from '@/lib/emi-plans';
import { formatMoney } from '@/lib/money';
import { formatDisplayDate, fromISODate, parseAmountInput, toISODate } from '@/lib/statement-dates';
import type { StatementUploadSource } from '@/lib/statements';
import { previewEMISchedule } from '@/lib/emi-preview';

const TText = cssInterop(ThemedText, { className: 'style' });

const TENURE_OPTIONS = [3, 6, 9, 12, 18, 24];

export type EMIPlanLetterChoice = {
  source: StatementUploadSource;
  /** The card the letter is for, when it is not the one this opened from. */
  accountId?: number;
};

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
 *
 * The bank's EMI letter fills all of it in. What was read stays editable, and
 * changing the amount, rate, months or first date drops the bank's own month
 * table, which no longer describes the plan.
 */
export function EMIPlanFormSheet({
  visible,
  cardName,
  card,
  accounts = [],
  letterCredits,
  submitting,
  error,
  onClose,
  onSubmit,
  onAddToPlan,
}: {
  visible: boolean;
  cardName: string;
  /** The card this opened from, to notice a letter for another one. */
  card?: Pick<Account, 'id' | 'last4'>;
  accounts?: Pick<Account, 'id' | 'name'>[];
  /** AI credits a letter costs to read; unknown hides the price. */
  letterCredits?: number;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  /** `payer` is set when a friend is paying the EMI back; `payerName` is who. */
  onSubmit: (
    payload: EMIPlanPayload,
    payer?: EMIPlanPayerInput,
    payerName?: string,
    /** The letter it was filled from, to upload and keep with the plan. */
    letter?: EMIPlanLetterChoice
  ) => void;
  /** The letter is about an EMI already in Finnri: put it there instead. */
  onAddToPlan?: (planId: number, source: StatementUploadSource, read: EMILetterRead) => void;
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

  const [firstInstallment, setFirstInstallment] = useState('');
  const [includeFee, setIncludeFee] = useState(true);
  const [replaceEntry, setReplaceEntry] = useState(true);
  const [showMonths, setShowMonths] = useState(false);
  const letter = useEMILetter({
    onRead: (read) => {
      // Only what the letter had: nothing typed is wiped by a gap in it.
      const bought = read.source_entry?.title || read.merchant;
      if (bought) setTitle((current) => current.trim() || bought);
      if (read.principal > 0) setPrincipal(String(read.principal));
      if (read.tenure_months > 0) setTenure(read.tenure_months);
      if (read.annual_rate_pct !== null) setRate(read.annual_rate_pct > 0 ? String(read.annual_rate_pct) : '');
      const boughtOn = read.purchased_on || read.source_entry?.date;
      if (boughtOn) setPurchasedOn(boughtOn);
      setFirstInstallment(read.first_installment || read.schedule[0]?.date || '');
      setIncludeFee(true);
      setReplaceEntry(true);
    },
  });
  const { read, isReading, reset: resetLetter } = letter;

  useEffect(() => {
    if (!visible) return;
    resetLetter();
    setFirstInstallment('');
    setShowMonths(false);
    setTitle('');
    setPrincipal('');
    setTenure(12);
    setRate('');
    setPurchasedOn(toISODate(new Date()));
    setWhoPays('me');
    setPayerDraft(emptyPayerDraft());
  }, [visible, resetLetter]);

  const principalValue = parseAmountInput(principal);
  const rateValue = Number.parseFloat(rate.replace(/[^0-9.]/g, '')) || 0;

  const readFirst = read ? read.first_installment || read.schedule[0]?.date || '' : '';
  const letterEdited = Boolean(
    read &&
      (Math.abs(principalValue - read.principal) >= 0.005 ||
        tenure !== read.tenure_months ||
        Math.abs(rateValue - (read.annual_rate_pct ?? 0)) >= 0.005 ||
        firstInstallment !== readFirst)
  );
  const fee = read && includeFee ? read.fee_with_gst : 0;
  // The bank's own months, with the fee on the first one it is billed with.
  const months =
    read && !letterEdited
      ? read.schedule.map((month, index) => ({
          date: month.date,
          amount: Math.round((month.amount + (index === 0 ? fee : 0)) * 100) / 100,
          charges_part: month.charges + (index === 0 ? fee : 0),
        }))
      : [];
  const monthsVary = months.length > 0 ? emiMonthsVary(months) : Boolean(read && (read.gst_pct > 0 || fee > 0));
  const matchedEntry =
    read?.source_entry && Math.abs(read.source_entry.amount - principalValue) < 0.005 ? read.source_entry : null;
  const otherCard = read?.account_id && card && read.account_id !== card.id ? read.account_id : undefined;
  const cardNotice = !read
    ? null
    : otherCard
      ? `This letter is for ${accounts.find((account) => account.id === otherCard)?.name ?? 'another of your cards'}. The EMI goes on that card.`
      : read.card_last4 && card?.last4 && card.last4 !== read.card_last4
        ? `This letter is for a card ending ${read.card_last4}. This card ends ${card.last4}.`
        : null;
  const existingPlan = onAddToPlan ? (read?.existing_plan ?? null) : null;

  const preview = useMemo(
    () =>
      principalValue > 0 ? previewEMISchedule(principalValue, rateValue, tenure) : null,
    [principalValue, rateValue, tenure]
  );

  const friendPays = whoPays === 'friend';
  // Shown only once a friend is picked: before that the button is simply off.
  const payerProblem = friendPays && payerDraft.friendId ? payerDraftProblem(payerDraft) : null;
  const payerReady = !friendPays || (payerDraft.friendId !== null && !payerProblem);
  const canSubmit = title.trim().length > 0 && principalValue > 0 && payerReady && !submitting && !isReading;

  const whoPaysFields = (
    <>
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
            monthsVary={monthsVary}
            feeIncluded={fee > 0}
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
    </>
  );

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
        <SheetLabel>Bank’s EMI letter (optional)</SheetLabel>
        <EMILetterPicker
          letter={letter}
          readOnPick
          onLeave={onClose}
          hint={
            read
              ? `Filled in from ${read.issuer ? `your ${read.issuer} letter` : 'the letter'}. Check it before saving.${
                  read.credits_charged ? ` Used ${read.credits_charged} AI credits.` : ''
                }`
              : `Got an email or PDF from your bank about this EMI? Finnri fills the rest in and keeps the letter with it. It is read by an AI service${
                  letterCredits ? ` (${letterCredits} credits)` : ''
                }; any password is never stored.`
          }
        />
        {cardNotice ? (
          <TText
            testID="emi-letter-card-notice"
            className="mt-3 text-xs"
            style={{ fontFamily: Fonts.title, color: theme.warning }}>
            {cardNotice}
          </TText>
        ) : null}
        {existingPlan && read && letter.source ? (
          <View
            testID="emi-letter-existing"
            className="mt-3 rounded-[18px] px-4 py-4"
            style={{ backgroundColor: theme.secondary }}>
            <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
              Is this “{existingPlan.title}”?
            </TText>
            <TText className="mt-1 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
              That EMI of {formatMoney(existingPlan.principal)} is already in Finnri. Adding the letter to it
              matches its months, instead of counting the EMI twice.
            </TText>
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={`Add the letter to ${existingPlan.title}`}
              disabled={submitting}
              onPress={() => {
                if (letter.source) onAddToPlan?.(existingPlan.id, letter.source, read);
              }}
              pressedStyle={{ opacity: 0.8 }}
              className="mt-3 h-11 items-center justify-center rounded-full"
              style={{ backgroundColor: theme.accent }}>
              <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.onAccent }}>
                Yes, add the letter to it
              </TText>
            </PressableView>
          </View>
        ) : null}

        {/* The letter answered everything else, so its one question comes first. */}
        {read ? whoPaysFields : null}

        <SheetLabel>What did you buy?</SheetLabel>
        <SheetInput
          value={title}
          onChangeText={setTitle}
          placeholder="iPhone 17"
          icon="tag-outline"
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
            {tenureOptions(tenure).map((months) => (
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

        {read ? (
          <>
            <SheetLabel>First EMI on</SheetLabel>
            <DateField
              value={firstInstallment}
              onPress={async () => {
                const selected = await pickDate({
                  title: 'First EMI on',
                  value: fromISODate(firstInstallment || purchasedOn),
                });
                if (selected) setFirstInstallment(toISODate(selected));
              }}
            />
          </>
        ) : null}
        {read && read.fee_with_gst > 0 ? (
          <SwitchRow
            label={`Add the ${formatMoney(read.fee_with_gst)} processing fee to the first month`}
            value={includeFee}
            onChange={setIncludeFee}
          />
        ) : null}
        {matchedEntry ? (
          <SwitchRow
            label={`Replace “${matchedEntry.title}” of ${formatDisplayDate(matchedEntry.date)} with this EMI, so it isn’t counted twice`}
            value={replaceEntry}
            onChange={setReplaceEntry}
          />
        ) : null}

        {read ? null : whoPaysFields}

        {preview && (
          <View
            className="mt-5 rounded-[22px] px-4 py-4"
            style={{ backgroundColor: theme.secondary }}>
            {months.length > 0 ? (
              <View {...reveal.target('months')}>
                <PreviewRow
                  label={`First EMI, ${formatDisplayDate(months[0].date)}`}
                  value={formatMoney(months[0].amount)}
                />
                {showMonths
                  ? months.slice(1).map((month, index) => (
                      <PreviewRow
                        key={month.date}
                        label={`EMI ${index + 2}, ${formatDisplayDate(month.date)}`}
                        value={formatMoney(month.amount)}
                      />
                    ))
                  : null}
                {months.length > 1 ? (
                  <PressableView
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showMonths }}
                    hitSlop={8}
                    onPress={() => {
                      if (!showMonths) reveal.expect('months', { align: 'top' });
                      setShowMonths(!showMonths);
                    }}
                    pressedStyle={{ opacity: 0.6 }}
                    className="py-1.5">
                    <TText className="text-xs" style={{ fontFamily: Fonts.title, color: theme.accentText }}>
                      {showMonths ? 'Hide the months' : `See all ${months.length} months`}
                    </TText>
                  </PressableView>
                ) : null}
                <PreviewRow
                  label="Total payable"
                  value={formatMoney(months.reduce((sum, month) => sum + month.amount, 0))}
                />
              </View>
            ) : (
              <>
                <PreviewRow label="Monthly instalment" value={formatMoney(preview.monthlyAmount)} />
                {preview.totalInterest > 0 && (
                  <PreviewRow label="Total interest" value={formatMoney(preview.totalInterest)} />
                )}
                <PreviewRow label="Total payable" value={formatMoney(preview.totalPayment)} />
                {monthsVary ? (
                  <TText className="mt-1 text-[11px]" style={{ fontFamily: Fonts.body, color: theme.muted }}>
                    {[
                      read && read.gst_pct > 0 ? `${read.gst_pct}% GST on the interest` : null,
                      fee > 0 ? 'the processing fee' : null,
                    ]
                      .filter(Boolean)
                      .join(' and ')}{' '}
                    is added when you save.
                  </TText>
                ) : null}
              </>
            )}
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
                ...(read
                  ? {
                      ...(firstInstallment ? { first_installment: firstInstallment } : null),
                      ...(matchedEntry?.merchant || read.merchant
                        ? { merchant: matchedEntry?.merchant || read.merchant }
                        : null),
                      ...(matchedEntry?.category ? { category: matchedEntry.category } : null),
                      ...(matchedEntry && replaceEntry ? { source_entry_id: matchedEntry.id } : null),
                      ...letterTerms(read, { includeFee, edited: letterEdited }),
                    }
                  : null),
              },
              friendPays
                ? (payerInputFromDraft(payerDraft, {
                    cardMonthlyAmount: preview?.monthlyAmount,
                    monthsVary,
                  }) ?? undefined)
                : undefined,
              friendPays ? payerDraft.friendName : undefined,
              letter.source ? { source: letter.source, ...(otherCard ? { accountId: otherCard } : null) } : undefined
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

/** The usual lengths, with the letter's own when it is another one. */
const tenureOptions = (tenure: number) =>
  TENURE_OPTIONS.includes(tenure) ? TENURE_OPTIONS : [...TENURE_OPTIONS, tenure].sort((a, b) => a - b);

function SwitchRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const theme = useThemeTokens().colors;
  return (
    <View className="mt-4 flex-row items-center gap-3">
      <TText className="min-w-0 flex-1 text-sm" style={{ fontFamily: Fonts.body, color: theme.text }}>
        {label}
      </TText>
      <HapticSwitch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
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

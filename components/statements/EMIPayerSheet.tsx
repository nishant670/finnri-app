import { cssInterop } from 'nativewind';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EMIPayerFields } from '@/components/statements/EMIPayerFields';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { PressableView } from '@/components/ui/PressableView';
import { RevealScrollView } from '@/components/ui/RevealScrollView';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { Fonts } from '@/constants/theme';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { emiMonthsVary } from '@/lib/emi-letter';
import type { EMIPlanPayerInput } from '@/lib/emi-payer';
import {
  billedInstallmentCount,
  emptyPayerDraft,
  payerDraftFrom,
  payerDraftProblem,
  payerInputFromDraft,
  type EMIPayerDraft,
} from '@/lib/emi-payer-form';
import type { EMIPlan } from '@/lib/emi-plans';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * Adds the friend paying an existing plan back, or changes their terms.
 *
 * Saving replaces the terms as a whole. Months the card has already billed are
 * never rewritten: new terms apply from the next month, and the months already
 * billed are only added to what the friend owes when the switch says so.
 */
export function EMIPayerSheet({
  plan,
  visible,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  plan: EMIPlan;
  visible: boolean;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: EMIPlanPayerInput) => void;
}) {
  const theme = useThemeTokens().colors;
  const sheetBottom = useBottomInset(24);
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<EMIPayerDraft>(emptyPayerDraft);

  // A payer who was removed is history: adding one again starts from blank.
  const current = plan.payer && plan.payer.status !== 'ended' ? plan.payer : null;
  const monthsVary = emiMonthsVary(plan.installments);
  const billedCount = billedInstallmentCount(plan.installments);
  // Months the card billed before the friend was added, or while they were
  // away, are not on the friend's schedule yet.
  const billedNotCharged = Math.max(
    0,
    billedCount - (current?.dues.filter((due) => due.billed).length ?? 0)
  );
  // Once months or payments are on record for this friend the server refuses a
  // different one, so the row is not offered as something to change.
  const friendLocked = Boolean(
    current &&
      (current.dues.some((due) => due.billed) || current.paid_amount + current.pending_amount > 0)
  );

  useEffect(() => {
    if (!visible) return;
    setDraft(current ? payerDraftFrom(current) : emptyPayerDraft());
    // Seeded when the sheet opens, not each time the plan reloads under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const problem = draft.friendId ? payerDraftProblem(draft) : null;
  const canSubmit = draft.friendId !== null && !problem && !submitting;
  const submit = () => {
    const input = payerInputFromDraft(draft, {
      cardMonthlyAmount: plan.monthly_amount,
      monthsVary,
      canIncludeBilled: billedNotCharged > 0,
    });
    if (input) onSubmit(input);
  };

  return (
    <AnimatedBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard
      // Below the clock when the keyboard makes it as tall as the screen.
      containerStyle={{ paddingTop: insets.top }}>
      <View
        testID="emi-payer-sheet"
        className="rounded-t-[28px] border px-6 pt-5"
        style={{
          backgroundColor: theme.card,
          borderColor: theme.border,
          paddingBottom: sheetBottom,
          flexShrink: 1,
        }}>
        <View className="mb-1 flex-row items-center justify-between">
          <TText
            accessibilityRole="header"
            className="text-xl"
            style={{ fontFamily: Fonts.title, color: theme.text }}>
            {current ? 'Change who pays' : 'Who pays this EMI?'}
          </TText>
          <SheetCloseButton onPress={onClose} />
        </View>
        <TText className="text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
          {plan.title}
        </TText>

        {error && <ErrorBanner message={error} style={{ marginTop: 12 }} />}

        <RevealScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          style={{ flexGrow: 0, flexShrink: 1 }}>
          <TText className="mt-3 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            {current?.status === 'accepted'
              ? 'A change applies from the next month the card bills. They are told what changed.'
              : 'Each month becomes money they owe you and stays out of your spending. Finnri reminds them once they accept. It’s free.'}
          </TText>
          <EMIPayerFields
            draft={draft}
            onChange={setDraft}
            cardMonthlyAmount={plan.monthly_amount}
            monthsVary={monthsVary}
            billedCount={billedNotCharged}
            friendLocked={friendLocked}
          />
          {problem ? (
            <TText
              className="mt-3 text-xs"
              accessibilityLiveRegion="polite"
              style={{ fontFamily: Fonts.body, color: theme.negative }}>
              {problem}
            </TText>
          ) : null}
        </RevealScrollView>

        <PressableView
          accessibilityRole="button"
          accessibilityLabel={current ? 'Save changes' : 'Add them to this EMI'}
          disabled={!canSubmit}
          onPress={submit}
          pressedStyle={{ opacity: 0.85 }}
          className="mt-6 h-14 items-center justify-center rounded-full"
          style={{ backgroundColor: canSubmit ? theme.accent : theme.secondary }}>
          {submitting ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <TText
              className="text-base"
              style={{ fontFamily: Fonts.title, color: canSubmit ? theme.onAccent : theme.muted }}>
              {current ? 'Save changes' : 'Add to this EMI'}
            </TText>
          )}
        </PressableView>
      </View>
    </AnimatedBottomSheet>
  );
}

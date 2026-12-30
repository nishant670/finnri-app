import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { cssInterop } from 'nativewind';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { EMILetterSheet } from '@/components/statements/EMILetterSheet';
import { EMIPlanLetterCard } from '@/components/statements/EMIPlanLetterCard';
import { EMIPayerSection } from '@/components/statements/EMIPayerSection';
import { EMIPayerSheet } from '@/components/statements/EMIPayerSheet';
import { EMIPlanActionsSheet } from '@/components/statements/EMIPlanActionsSheet';
import { ForecloseEMIDialog } from '@/components/statements/ForecloseEMIDialog';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { RevealScrollView, useScrollRevealController } from '@/components/ui/RevealScrollView';
import { StateView } from '@/components/ui/StateView';
import { ThemedDeleteDialog } from '@/components/ui/ThemedConfirmDialog';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchBillingStatus } from '@/lib/billing';
import {
  firstName,
  saveEMIPlanPayer,
  withNormalizedPayer,
  type EMIPlanPayerInput,
} from '@/lib/emi-payer';
import {
  EMIInstallment,
  EMIPlan,
  EMIPlanApiError,
  deleteEMIPlan,
  emiInstallmentStatusLabels,
  fetchEMIPlan,
  forecloseEMIPlan,
  isNoCostEMI,
  type FriendDuesChoice,
} from '@/lib/emi-plans';
import { formatMoney } from '@/lib/money';
import { calendarDay } from '@/lib/statement-dates';

const TText = cssInterop(ThemedText, { className: 'style' });

const formatDay = (value: string) => {
  const parsed = new Date(`${calendarDay(value)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * One EMI plan and its full schedule.
 *
 * The schedule is shown month by month with the principal/interest split
 * visible, because on an interest-bearing plan those two numbers explain
 * something the monthly figure alone cannot: why the limit comes back more
 * slowly than the instalment suggests.
 *
 * When a friend is paying the plan back (Friend's EMI), their card and their
 * months sit above the card's own schedule: that is the part with something
 * to do in it. `due` in the route is the month a notification was about.
 */
export default function EMIPlanDetailScreen() {
  const { id, due } = useLocalSearchParams<{ id?: string; due?: string }>();
  const planId = Number(id);
  const highlightDueId = due && Number.isFinite(Number(due)) ? Number(due) : null;
  const reveal = useScrollRevealController();
  const revealedDue = useRef<number | null>(null);
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const { token } = useAuthStore();

  const [plan, setPlan] = useState<EMIPlan | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [isForecloseVisible, setIsForecloseVisible] = useState(false);
  const [isDeleteVisible, setIsDeleteVisible] = useState(false);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [isLetterVisible, setIsLetterVisible] = useState(false);
  const [letterCredits, setLetterCredits] = useState<number | undefined>();
  const [isPayerSheetVisible, setIsPayerSheetVisible] = useState(false);
  const [isSavingPayer, setIsSavingPayer] = useState(false);
  const [payerError, setPayerError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !Number.isFinite(planId) || planId <= 0) {
      setIsLoading(false);
      setError('Plan not found.');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setPlan(withNormalizedPayer(await fetchEMIPlan(token, planId)));
    } catch (loadError) {
      setError(getFriendlyErrorMessage(loadError, 'Unable to load this EMI plan.'));
    } finally {
      setIsLoading(false);
    }
  }, [planId, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // The price of reading a letter, asked for only when one is being added.
  useEffect(() => {
    if (!token || !isLetterVisible || letterCredits) return;
    fetchBillingStatus(token).then(
      (status) => setLetterCredits(status.credits.capture_credits?.emi_letter),
      () => undefined
    );
  }, [isLetterVisible, letterCredits, token]);

  // Opened from a reminder about one month: bring that month into view, once.
  const hasHighlightedDue = Boolean(
    highlightDueId && plan?.payer?.dues.some((each) => each.id === highlightDueId)
  );
  useEffect(() => {
    if (!hasHighlightedDue || !highlightDueId || revealedDue.current === highlightDueId) return;
    revealedDue.current = highlightDueId;
    // After the rows have been laid out.
    const timer = setTimeout(() => reveal.now(`due-${highlightDueId}`, { align: 'top' }), 250);
    return () => clearTimeout(timer);
  }, [hasHighlightedDue, highlightDueId, reveal]);

  const openPayerSheet = () => {
    setPayerError(null);
    setIsPayerSheetVisible(true);
  };

  const handleSavePayer = async (input: EMIPlanPayerInput) => {
    if (!token || !plan) return;
    setIsSavingPayer(true);
    setPayerError(null);
    try {
      setPlan(await saveEMIPlanPayer(token, plan.id, input));
      setIsPayerSheetVisible(false);
    } catch (saveError) {
      setPayerError(getFriendlyErrorMessage(saveError, 'Unable to save who pays this EMI.'));
    } finally {
      setIsSavingPayer(false);
    }
  };

  const handleForeclose = async (friendDues?: FriendDuesChoice) => {
    if (!token || !plan) return;
    setIsPending(true);
    try {
      setPlan(withNormalizedPayer(await (friendDues
        ? forecloseEMIPlan(token, plan.id, friendDues)
        : forecloseEMIPlan(token, plan.id))));
      setIsForecloseVisible(false);
    } catch (forecloseError) {
      if (forecloseError instanceof EMIPlanApiError && forecloseError.code === 'emi_plan_not_active') {
        // Closed already: the first try went through and its answer was lost.
        setIsForecloseVisible(false);
        await load();
        return;
      }
      setError(getFriendlyErrorMessage(forecloseError, 'Unable to foreclose this plan.'));
    } finally {
      setIsPending(false);
    }
  };

  const handleDelete = async () => {
    if (!token || !plan) return;
    setIsPending(true);
    try {
      await deleteEMIPlan(token, plan.id);
      router.back();
    } catch (deleteError) {
      setError(getFriendlyErrorMessage(deleteError, 'Unable to delete this plan.'));
      setIsPending(false);
    }
  };

  if (!plan) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <View className="flex-1 justify-center">
          {isLoading ? null : (
            <StateView
              icon="calendar-sync-outline"
              title="Plan did not load"
              message={error ?? 'This EMI plan could not be found.'}
              actionLabel="Try again"
              onAction={() => void load()}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const { progress } = plan;
  const active = plan.status === 'active';
  const payer = plan.payer ?? null;
  const livePayer = payer && payer.status !== 'ended' ? payer : null;
  const payerName = payer ? firstName(payer.friend_name) : '';
  const payerHasPayments = Boolean(payer && payer.paid_amount + payer.pending_amount > 0);

  return (
    <SafeAreaView className="flex-1" edges={['top', 'left', 'right', 'bottom']}>
      <View className="flex-1" style={{ backgroundColor: theme.background }}>
        <View className="flex-row items-center justify-between px-6 pb-4 pt-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            className="h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: theme.card }}>
            <MaterialCommunityIcons name="chevron-left" size={28} color={theme.text} />
          </Pressable>
          <TText
            className="text-sm uppercase"
            style={{ fontFamily: Fonts.title, color: theme.text, letterSpacing: 1.2 }}>
            EMI Plan
          </TText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options for this plan"
            onPress={() => setIsMenuVisible(true)}
            className="h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: theme.card }}>
            <MaterialCommunityIcons name="dots-horizontal" size={22} color={theme.text} />
          </Pressable>
        </View>

        <RevealScrollView
          reveal={reveal}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 80 }}>
          {error && <ErrorBanner message={error} style={{ marginBottom: 16 }} />}

          <View
            className="rounded-[28px] border px-5 py-6"
            style={{ backgroundColor: theme.card, borderColor: theme.border }}>
            <TText
              className="text-xl"
              numberOfLines={2}
              style={{ fontFamily: Fonts.title, color: theme.text }}>
              {plan.title}
            </TText>
            <TText className="mt-1 text-xs" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
              {formatMoney(plan.principal)} over {plan.tenure_months} months
              {isNoCostEMI(plan) ? ' · No cost EMI' : ` · ${plan.annual_rate_pct}% p.a.`}
            </TText>

            <TText
              className="mt-5 text-xs uppercase"
              style={{ fontFamily: Fonts.title, color: '#8EA0B8', letterSpacing: 1.3 }}>
              Monthly instalment
            </TText>
            <TText
              className="mt-1 text-[32px]"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ fontFamily: Fonts.title, color: theme.text }}>
              {formatMoney(plan.monthly_amount)}
            </TText>

            <View className="mt-5 flex-row flex-wrap gap-x-6 gap-y-3">
              <MetaItem
                label="Paid"
                value={`${progress.installments_paid} of ${progress.installments_total}`}
              />
              <MetaItem label="Left to repay" value={formatMoney(progress.principal_remaining)} />
              {progress.next_due_date && (
                <MetaItem label="Next" value={formatDay(progress.next_due_date)} />
              )}
              {plan.total_interest > 0 && (
                <MetaItem label="Total interest" value={formatMoney(plan.total_interest)} />
              )}
            </View>

            {/* The purple arc on the card's ring, explained. */}
            {progress.blocked_principal > 0 && (
              <View className="mt-5 flex-row items-start gap-2">
                <View
                  className="mt-1 h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: '#8B5CF6' }}
                />
                <TText
                  className="min-w-0 flex-1 text-xs"
                  style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
                  {formatMoney(progress.blocked_principal)} of your credit limit is held for
                  instalments not yet billed. It comes back as each one is paid.
                </TText>
              </View>
            )}

            {!active && (
              <View
                className="mt-5 self-start rounded-full px-3 py-1.5"
                style={{ backgroundColor: theme.secondary }}>
                <TText className="text-xs" style={{ fontFamily: Fonts.title, color: '#64748B' }}>
                  {plan.status === 'foreclosed' ? 'Foreclosed' : 'Completed'}
                </TText>
              </View>
            )}

            {active && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setIsForecloseVisible(true)}
                className="mt-5 h-12 items-center justify-center rounded-full border"
                style={{ borderColor: theme.border }}>
                <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
                  Foreclose plan
                </TText>
              </Pressable>
            )}
          </View>

          {payer ? (
            <EMIPayerSection
              plan={plan}
              payer={payer}
              highlightDueId={highlightDueId}
              reveal={reveal}
              onPlanChange={setPlan}
              onReload={load}
              onChange={openPayerSheet}
            />
          ) : null}

          <TText className="mt-8 text-lg" style={{ fontFamily: Fonts.title, color: theme.text }}>
            {payer ? 'On your card' : 'Schedule'}
          </TText>

          <View className="mt-4 gap-2">
            {(plan.installments ?? []).map((installment) => (
              <InstallmentRow
                key={installment.id}
                installment={installment}
                showSplit={!isNoCostEMI(plan)}
              />
            ))}
          </View>

          {plan.letter_files?.length ? (
            <EMIPlanLetterCard files={plan.letter_files} title={plan.title} />
          ) : null}
        </RevealScrollView>

        <EMIPlanActionsSheet
          plan={plan}
          visible={isMenuVisible}
          onClose={() => setIsMenuVisible(false)}
          onForeclose={() => setIsForecloseVisible(true)}
          onDelete={() => setIsDeleteVisible(true)}
          onEditPayer={openPayerSheet}
          onLetter={() => setIsLetterVisible(true)}
        />

        <EMILetterSheet
          plan={plan}
          visible={isLetterVisible}
          readCredits={letterCredits}
          onClose={() => setIsLetterVisible(false)}
          onSaved={(next) => {
            setIsLetterVisible(false);
            setPlan(next);
          }}
        />

        <EMIPayerSheet
          plan={plan}
          visible={isPayerSheetVisible}
          submitting={isSavingPayer}
          error={payerError}
          onClose={() => {
            if (!isSavingPayer) setIsPayerSheetVisible(false);
          }}
          onSubmit={(input) => void handleSavePayer(input)}
        />

        <ForecloseEMIDialog
          visible={isForecloseVisible}
          payer={payer}
          loading={isPending}
          onCancel={() => setIsForecloseVisible(false)}
          onConfirm={(friendDues) => void handleForeclose(friendDues)}
        />

        <ThemedDeleteDialog
          visible={isDeleteVisible}
          title={`Delete ${plan.title}?`}
          message={
            'The plan and the instalment transactions it created are removed. Transactions you added yourself are kept.' +
            (payerHasPayments
              ? ` ${payerName} has payments recorded on this EMI: those stay in your group with them, and the unpaid months are removed from what they owe.`
              : livePayer
                ? ` ${payerName}’s unpaid months are removed from what they owe, and they are told.`
                : '')
          }
          confirmLabel="Delete"
          loading={isPending}
          onCancel={() => setIsDeleteVisible(false)}
          onConfirm={() => void handleDelete()}
        />
      </View>
    </SafeAreaView>
  );
}

function InstallmentRow({
  installment,
  showSplit,
}: {
  installment: EMIInstallment;
  showSplit: boolean;
}) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const light = themeTokens.mode === 'light';

  const paid = installment.status === 'paid';
  const billed = installment.status === 'billed';

  return (
    <View
      className="flex-row items-center justify-between rounded-[20px] border px-4 py-3"
      style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <View className="min-w-0 flex-1">
        <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
          {formatMoney(installment.amount)}
        </TText>
        <TText className="mt-0.5 text-[11px]" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
          {formatDay(installment.due_date)}
          {/* Only the principal releases limit, so on an interest-bearing plan
              the split is the difference between what is paid and what comes
              back. */}
          {showSplit
            ? ` · ${formatMoney(installment.principal_part)} principal + ${formatMoney(
                installment.interest_part
              )} interest`
            : ''}
          {(installment.charges_part ?? 0) > 0
            ? `${showSplit ? ' +' : ' ·'} ${formatMoney(installment.charges_part)} GST and fees`
            : ''}
        </TText>
      </View>
      <View
        className="rounded-full px-2.5 py-1"
        style={{
          backgroundColor: paid
            ? 'rgba(22,163,74,0.12)'
            : billed
              ? 'rgba(139,92,246,0.14)'
              : light
                ? '#F1F5F9'
                : '#243142',
        }}>
        <TText
          className="text-[11px]"
          style={{
            fontFamily: Fonts.title,
            color: paid ? '#16A34A' : billed ? '#8B5CF6' : '#64748B',
          }}>
          {emiInstallmentStatusLabels[installment.status]}
        </TText>
      </View>
    </View>
  );
}

function MetaItem({ label, value }: { label: string; value: string }) {
  const theme = useThemeTokens().colors;
  return (
    <View>
      <TText
        className="text-[10px] uppercase"
        style={{ fontFamily: Fonts.title, color: '#8EA0B8', letterSpacing: 1 }}>
        {label}
      </TText>
      <TText className="mt-1 text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
        {value}
      </TText>
    </View>
  );
}

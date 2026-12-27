import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { cssInterop } from 'nativewind';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FriendEMIAdjustCard } from '@/components/emi/EMIAdjustCard';
import { EMIActionButton, EMIDueRow } from '@/components/emi/EMIDueRow';
import { EMIPaymentSheet } from '@/components/emi/EMIPaymentSheet';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { RevealScrollView, useScrollRevealController } from '@/components/ui/RevealScrollView';
import { StateView } from '@/components/ui/StateView';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useUndoEMIMonth } from '@/hooks/use-undo-emi-month';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  acceptEMIRequest,
  declineEMIRequest,
  emiDayLabel,
  emiTermsLine,
  fetchEMIRequest,
  firstName,
  markEMIDuePaid,
  muteEMIRequest,
  emiPaymentKeyFor,
  payableDue,
  payerDueRow,
  restDue,
  type HeldEMIPaymentKey,
  type EMIDuePaymentInput,
  type EMIPayerDue,
  type EMIRequest,
} from '@/lib/emi-payer';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';
import { decideSplitSettlement } from '@/lib/splits';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * A friend's EMI, as the friend paying it back sees it.
 *
 * Reached from the request and reminder notifications, and from the Splits
 * tab. It shows what the plan's owner chose to share: what was bought, the
 * amounts and dates, and who it is from. Never the card, the bank or the limit.
 *
 * Opening it is itself the signal the owner is shown as "Seen": loading the
 * request stamps the visit on the server. So this screen always loads fresh,
 * and never draws from a copy handed over by the list that opened it.
 *
 * `due` in the route is the month a reminder was about.
 */
export default function EMIRequestScreen() {
  const { id, due } = useLocalSearchParams<{ id?: string; due?: string }>();
  const requestId = Number(id);
  const highlightDueId = due && Number.isFinite(Number(due)) ? Number(due) : null;
  const theme = useThemeTokens().colors;
  const { token } = useAuthStore();
  const dialog = useAppDialog();
  const footerBottom = useBottomInset(16);
  const reveal = useScrollRevealController();
  const revealedDue = useRef<number | null>(null);

  const [request, setRequest] = useState<EMIRequest | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [payingDue, setPayingDue] = useState<EMIPayerDue | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  // One key per attempt, kept until a send is answered, so a retry (even
  // after the sheet was closed and opened again) lands once.
  const paymentKey = useRef<HeldEMIPaymentKey | null>(null);

  const load = useCallback(async () => {
    if (!token || !Number.isFinite(requestId) || requestId <= 0) {
      setIsLoading(false);
      setLoadError('This EMI request is no longer here.');
      return;
    }
    setLoadError(null);
    try {
      setRequest(await fetchEMIRequest(token, requestId));
    } catch (requestError) {
      setLoadError(getFriendlyErrorMessage(requestError, 'Unable to load this EMI.'));
    } finally {
      setIsLoading(false);
    }
  }, [requestId, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const adjusted = useUndoEMIMonth(request?.owner_name, load);

  const hasHighlightedDue = Boolean(
    highlightDueId && request?.dues.some((each) => each.id === highlightDueId)
  );
  useEffect(() => {
    if (!hasHighlightedDue || !highlightDueId || revealedDue.current === highlightDueId) return;
    revealedDue.current = highlightDueId;
    const timer = setTimeout(() => reveal.now(`due-${highlightDueId}`, { align: 'top' }), 250);
    return () => clearTimeout(timer);
  }, [hasHighlightedDue, highlightDueId, reveal]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/split');
  };

  if (!request) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <ScreenHeader title="EMI" onBack={goBack} />
        <View className="flex-1 justify-center">
          {isLoading ? null : (
            <StateView
              icon="calendar-account-outline"
              title="This EMI did not load"
              message={loadError ?? 'This EMI request is no longer here.'}
              actionLabel="Try again"
              onAction={() => {
                setIsLoading(true);
                void load();
              }}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const owner = firstName(request.owner_name);
  const pending = request.status === 'pending';
  const accepted = request.status === 'accepted';
  const payable = payableDue(request.dues);
  // The rest of the plan asked for at once: there is no monthly amount to show.
  const rest = restDue(request.dues);
  const firstDue = [...request.dues].sort((a, b) => a.seq - b.seq)[0] ?? null;

  const run = async (key: string, action: () => Promise<EMIRequest>, fallback: string) => {
    if (!token || busy) return;
    setBusy(key);
    setError(null);
    try {
      setRequest(await action());
      haptics.saved();
    } catch (actionError) {
      setError(getFriendlyErrorMessage(actionError, fallback));
      // Somebody answered from another phone: show what is true now.
      void load();
    } finally {
      setBusy(null);
    }
  };

  const accept = () =>
    run('accept', () => acceptEMIRequest(token ?? '', request.id), 'Unable to accept right now.');

  const decline = async () => {
    const confirmed = await dialog.confirm({
      title: 'Not your EMI?',
      message: `${owner} is told you said this isn’t yours, and Finnri sends you nothing more about it.`,
      confirmLabel: 'Not mine',
      cancelLabel: 'Go back',
      tone: 'warning',
    });
    if (!confirmed) return;
    await run('decline', () => declineEMIRequest(token ?? '', request.id), 'Unable to send that right now.');
  };

  const setMuted = async (muted: boolean) => {
    if (muted) {
      const confirmed = await dialog.confirm({
        title: 'Stop reminders for this EMI?',
        message: `Finnri stops reminding you about it, and ${owner} is told. What you owe doesn’t change, and you can turn reminders back on here.`,
        confirmLabel: 'Stop reminders',
        cancelLabel: 'Keep them',
        tone: 'warning',
      });
      if (!confirmed) return;
    }
    await run('mute', () => muteEMIRequest(token ?? '', request.id, muted), 'Unable to change reminders right now.');
  };

  const openPayment = (target: EMIPayerDue) => {
    paymentKey.current = emiPaymentKeyFor(paymentKey.current, target.id);
    setPayError(null);
    setPayingDue(target);
  };

  const submitPaid = async (input: EMIDuePaymentInput) => {
    if (!token || !payingDue || paying) return;
    setPaying(true);
    setPayError(null);
    try {
      const held = emiPaymentKeyFor(paymentKey.current, payingDue.id);
      paymentKey.current = held;
      const { request: next } = await markEMIDuePaid(token, payingDue.id, input, held.key);
      haptics.saved();
      paymentKey.current = null;
      setPayingDue(null);
      setRequest(next);
      void dialog.alert({
        title: 'Waiting on confirmation',
        message: `${owner} has been asked to confirm this payment. The month is marked paid once they do.`,
      });
    } catch (paidError) {
      setPayError(getFriendlyErrorMessage(paidError, 'Unable to record this payment right now.'));
      // The send may have landed without its answer: show what the server holds.
      void load();
    } finally {
      setPaying(false);
    }
  };

  const decide = async (target: EMIPayerDue, decision: 'confirm' | 'deny') => {
    const settlementId = target.pending_settlement?.id;
    if (!token || !settlementId || busy) return;
    setBusy(`${decision}-${target.id}`);
    setError(null);
    try {
      await decideSplitSettlement(token, settlementId, decision);
      haptics.saved();
      await load();
    } catch (decisionError) {
      setError(getFriendlyErrorMessage(decisionError, 'Unable to record that decision right now.'));
    } finally {
      setBusy(null);
    }
  };

  const statusNote =
    request.status === 'declined'
      ? `You said this isn’t yours. ${owner} was told, and nothing more is sent to you about it.`
      : request.status === 'stopped'
        ? 'You left this EMI. Nothing more is sent to you about it.' +
          (request.owed_amount > 0
            ? ` You still owe ${formatMoney(request.owed_amount)}. Once you pay, ${owner} can mark it received.`
            : '')
        : request.status === 'ended'
          ? `${owner} removed you from this EMI.` +
            (request.owed_amount > 0
              ? ` You still owe ${formatMoney(request.owed_amount)} for what was already billed.`
              : ' Months already billed stay in your group with them.')
          : null;

  return (
    <SafeAreaView className="flex-1" edges={['top', 'left', 'right']} style={{ backgroundColor: theme.background }}>
      <ScreenHeader title="EMI" onBack={goBack} />
      <RevealScrollView
        reveal={reveal}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: pending ? 24 : footerBottom + 32 }}>
        {error && <ErrorBanner message={error} style={{ marginBottom: 16 }} />}

        <View
          testID="emi-request-card"
          className="rounded-[28px] border px-5 py-6"
          style={{ backgroundColor: theme.card, borderColor: theme.border }}>
          <TText className="text-xs" style={{ fontFamily: Fonts.title, color: theme.muted }}>
            {pending ? `${owner} added you to an EMI` : `You pay ${owner}`}
          </TText>
          <TText
            className="mt-1 text-xl"
            numberOfLines={2}
            style={{ fontFamily: Fonts.title, color: theme.text }}>
            {request.title}
          </TText>
          {request.merchant ? (
            <TText className="mt-0.5 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
              {request.merchant}
            </TText>
          ) : null}

          <TText
            className="mt-5 text-[32px]"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ fontFamily: Fonts.title, color: theme.text }}>
            {formatMoney(rest ? rest.amount : request.monthly_amount)}
          </TText>
          <TText className="text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            {rest
              ? `for ${rest.label}, by ${emiDayLabel(rest.pay_by)}`
              : `${request.amount_varies ? 'about this ' : ''}a month for ${request.tenure_months} months${firstDue ? `, from ${emiDayLabel(firstDue.pay_by)}` : ''}`}
          </TText>

          <View className="mt-5 flex-row flex-wrap gap-x-6 gap-y-3">
            <Meta label="Total" value={formatMoney(request.total_amount)} />
            <Meta label="Paid" value={formatMoney(request.paid_amount)} />
            {request.owed_amount > 0 ? (
              <Meta label="Owed now" value={formatMoney(request.owed_amount)} />
            ) : null}
          </View>
          {rest ? null : (
            <TText className="mt-4 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
              {emiTermsLine(request)}
            </TText>
          )}
        </View>

        {pending ? (
          <TText className="mt-5 text-sm" style={{ fontFamily: Fonts.body, color: theme.text }}>
            Accept if this is right.{' '}
            {rest
              ? `It is what you owe ${owner}, and Finnri reminds you before it is due.`
              : `Each month is added to what you owe ${owner} when their card bills it, and Finnri reminds you before it is due.`}{' '}
            You see only what is on this screen,
            never {owner}’s card or bank. Finnri moves no money.
          </TText>
        ) : null}
        {statusNote ? (
          <TText className="mt-5 text-sm" style={{ fontFamily: Fonts.body, color: theme.text }}>
            {statusNote}
          </TText>
        ) : null}

        {accepted ? (
          <FriendEMIAdjustCard
            friendId={request.owner_friend_id}
            reloadKey={request}
            onChanged={() => void load()}
          />
        ) : null}

        {request.dues.length > 0 ? (
          <>
            <TText className="mt-8 text-lg" style={{ fontFamily: Fonts.title, color: theme.text }}>
              Schedule
            </TText>
            <View className="mt-4 gap-2">
              {request.dues.map((each) => {
                const row = payerDueRow(each, request, payable);
                return (
                  <View key={each.id} {...reveal.target(`due-${each.id}`)}>
                    <EMIDueRow
                      testID={`emi-due-${each.id}`}
                      label={each.label}
                      amount={each.amount}
                      line={row.line}
                      tone={row.tone}
                      detail={row.detail}
                      {...adjusted.rowProps(each)}
                      highlighted={highlightDueId === each.id}>
                      {row.canRespond ? (
                        <>
                          <EMIActionButton
                            kind="deny"
                            icon="close-circle-outline"
                            label="Deny"
                            accessibilityLabel={`Deny: you did not pay ${each.label}`}
                            disabled={Boolean(busy)}
                            busy={busy === `deny-${each.id}`}
                            onPress={() => void decide(each, 'deny')}
                          />
                          <EMIActionButton
                            kind="primary"
                            icon="check-circle-outline"
                            label="Confirm"
                            accessibilityLabel={`Confirm you paid ${each.label}`}
                            disabled={Boolean(busy)}
                            busy={busy === `confirm-${each.id}`}
                            onPress={() => void decide(each, 'confirm')}
                          />
                        </>
                      ) : row.canPay ? (
                        <EMIActionButton
                          kind="primary"
                          icon="hand-coin-outline"
                          label="I’ve paid"
                          accessibilityLabel={`I've paid ${each.label}`}
                          onPress={() => openPayment(each)}
                        />
                      ) : null}
                    </EMIDueRow>
                  </View>
                );
              })}
            </View>
          </>
        ) : null}

        {accepted ? (
          <View
            className="mt-6 flex-row items-center gap-3 rounded-[20px] border px-4 py-3"
            style={{ backgroundColor: theme.card, borderColor: theme.border }}>
            <MaterialCommunityIcons
              name={request.reminders_muted ? 'bell-off-outline' : 'bell-outline'}
              size={20}
              color={theme.text}
            />
            <View className="min-w-0 flex-1">
              <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
                Reminders for this EMI
              </TText>
              <TText className="mt-0.5 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
                {request.reminders_muted
                  ? `Off. ${owner} was told.`
                  : 'Before it’s due, on the day, and if it’s late. Never at night.'}
              </TText>
            </View>
            <HapticSwitch
              accessibilityLabel={request.reminders_muted ? 'Turn reminders back on' : 'Stop reminders'}
              value={!request.reminders_muted}
              disabled={busy === 'mute'}
              onValueChange={(on) => void setMuted(!on)}
            />
          </View>
        ) : null}
      </RevealScrollView>

      {pending ? (
        <View
          className="flex-row gap-3 border-t px-6 pt-3"
          style={{ borderColor: theme.border, backgroundColor: theme.background, paddingBottom: footerBottom }}>
          <Button
            variant="outline"
            height={50}
            label="Not mine"
            accessibilityLabel="Not mine: decline this EMI"
            loading={busy === 'decline'}
            disabled={Boolean(busy)}
            style={{ flex: 1 }}
            onPress={() => void decline()}
          />
          <PrimaryButton
            label="Accept"
            accessibilityLabel="Accept this EMI"
            loading={busy === 'accept'}
            disabled={Boolean(busy)}
            style={{ flex: 1 }}
            onPress={() => void accept()}
          />
        </View>
      ) : null}

      <EMIPaymentSheet
        due={payingDue}
        side="payer"
        otherName={owner}
        submitting={paying}
        error={payError}
        onClose={() => {
          if (!paying) setPayingDue(null);
        }}
        onSubmit={(input) => void submitPaid(input)}
      />
    </SafeAreaView>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  const theme = useThemeTokens().colors;
  return (
    <View>
      <TText
        className="text-[10px] uppercase"
        style={{ fontFamily: Fonts.title, color: theme.muted, letterSpacing: 1 }}>
        {label}
      </TText>
      <TText className="mt-1 text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
        {value}
      </TText>
    </View>
  );
}

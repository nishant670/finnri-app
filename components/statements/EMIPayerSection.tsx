import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { FriendEMIAdjustCard } from '@/components/emi/EMIAdjustCard';
import { EMIActionButton, EMIDueRow } from '@/components/emi/EMIDueRow';
import { EMIPaymentSheet } from '@/components/emi/EMIPaymentSheet';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import type { ScrollReveal } from '@/components/ui/RevealScrollView';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useUndoEMIMonth } from '@/hooks/use-undo-emi-month';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  dueOpenAmount,
  emiPayerStatusLine,
  emiReachLine,
  emiTermsLine,
  firstName,
  markEMIDueNudged,
  markEMIDueReceived,
  emiPaymentKeyFor,
  ownerDueRow,
  payableDue,
  removeEMIPlanPayer,
  restDue,
  type EMIDuePaymentInput,
  type EMIPayerDue,
  type EMIPlanPayer,
  type HeldEMIPaymentKey,
} from '@/lib/emi-payer';
import type { EMIPlan } from '@/lib/emi-plans';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';
import { INVITE_LINK_LIFETIME } from '@/lib/split-invite-link';
import { askWhetherSent } from '@/lib/ask-sent';
import { nudgeFriendAboutEMI, shareEMIInvite } from '@/lib/split-remind';
import { decideSplitSettlement } from '@/lib/splits';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * The friend paying this plan back, on the plan's own screen: who and on what
 * terms, whether Finnri's reminders reach them, and each month with what can
 * be done about it (plan section 2.5).
 *
 * Every action answers with the plan as it now stands, so the screen redraws
 * from the server's word rather than guessing what a payment closed: a payment
 * goes to the oldest unpaid month whichever month's button was tapped.
 */
export function EMIPayerSection({
  plan,
  payer,
  highlightDueId,
  reveal,
  onPlanChange,
  onReload,
  onChange,
}: {
  plan: EMIPlan;
  payer: EMIPlanPayer;
  /** The month a notification was about. */
  highlightDueId?: number | null;
  reveal?: ScrollReveal | null;
  onPlanChange: (plan: EMIPlan) => void;
  /** After Confirm / Deny, which answers with a settlement, not the plan. */
  onReload: () => Promise<void> | void;
  /** Open the sheet that changes the friend's terms. */
  onChange: () => void;
}) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const { token } = useAuthStore();
  const dialog = useAppDialog();

  const [busy, setBusy] = useState<string | null>(null);
  const [payingDue, setPayingDue] = useState<EMIPayerDue | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  // One key per attempt: a retry after a lost answer reuses it, so the server
  // answers with the payment it already wrote instead of writing a second.
  // The key is kept until a send is answered, even if the sheet is closed.
  const paymentKey = useRef<HeldEMIPaymentKey | null>(null);

  const adjusted = useUndoEMIMonth(payer.friend_name, onReload);

  const name = firstName(payer.friend_name);
  const live = payer.status !== 'ended';
  const payable = payableDue(payer.dues);
  const rest = restDue(payer.dues.filter((due) => dueOpenAmount(due) > 0));
  const reachLine = payer.reach === 'ok' ? null : emiReachLine(payer.reach, payer.friend_name);
  const canInvite = live && payer.reach === 'not_on_finnri' && Boolean(payer.invite_url);
  const paidOrPending = payer.paid_amount + payer.pending_amount;

  const fail = (error: unknown, fallback: string) =>
    dialog.alert({
      title: 'That didn’t go through',
      message: getFriendlyErrorMessage(error, fallback),
      tone: 'error',
    });

  const openPayment = (due: EMIPayerDue) => {
    paymentKey.current = emiPaymentKeyFor(paymentKey.current, due.id);
    setPayError(null);
    setPayingDue(due);
  };

  const submitReceived = async (input: EMIDuePaymentInput) => {
    if (!token || !payingDue || paying) return;
    setPaying(true);
    setPayError(null);
    try {
      const held = emiPaymentKeyFor(paymentKey.current, payingDue.id);
      paymentKey.current = held;
      const { plan: next, settlement } = await markEMIDueReceived(token, payingDue.id, input, held.key);
      haptics.saved();
      paymentKey.current = null;
      setPayingDue(null);
      onPlanChange(next);
      if (settlement.status === 'pending') {
        void dialog.alert({
          title: 'Waiting on confirmation',
          message: `${name} has been asked to confirm this payment. The month is marked paid once they do, and reopens if they deny it.`,
        });
      }
    } catch (error) {
      setPayError(getFriendlyErrorMessage(error, 'Unable to mark this month received right now.'));
      // The send may have landed without its answer: show what the server holds.
      void onReload();
    } finally {
      setPaying(false);
    }
  };

  const decide = async (due: EMIPayerDue, decision: 'confirm' | 'deny') => {
    const settlementId = due.pending_settlement?.id;
    if (!token || !settlementId || busy) return;
    setBusy(`${decision}-${due.id}`);
    try {
      // A null answer is somebody having answered already; the reload shows it.
      await decideSplitSettlement(token, settlementId, decision);
      haptics.saved();
      await onReload();
    } catch (error) {
      void fail(error, 'Unable to record that decision right now.');
    } finally {
      setBusy(null);
    }
  };

  // Recorded only when a message may have gone: it is what stops Finnri
  // suggesting another nudge for this month.
  const recordNudge = async (dueId: number) => {
    if (!token) return;
    setBusy(`nudge-${dueId}`);
    try {
      onPlanChange(await markEMIDueNudged(token, dueId));
    } catch (error) {
      void fail(error, 'Unable to record that nudge right now.');
    } finally {
      setBusy(null);
    }
  };

  const nudge = async (due: EMIPayerDue) => {
    if (!token || busy) return;
    setBusy(`nudge-${due.id}`);
    try {
      const channel = await nudgeFriendAboutEMI(
        {
          friendName: payer.friend_name,
          label: due.label,
          title: plan.title,
          amount: dueOpenAmount(due),
          payBy: due.pay_by,
          overdue: due.state === 'overdue',
          link: payer.invite_url,
        },
        payer.friend_phone
      );
      if (channel === 'unsure') askWhetherSent(token, () => void recordNudge(due.id));
      else if (channel !== 'none') await recordNudge(due.id);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!token || busy) return;
    const confirmed = await dialog.confirm({
      title: `Remove ${name} from this EMI?`,
      message: `${
        plan.status === 'active'
          ? 'Months the card has not billed yet go back to being your own spending.'
          : `${name} no longer pays the months still to come.`
      } Months already billed stay owed in your group with ${name}, and ${name} is told.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) return;
    setBusy('remove');
    try {
      onPlanChange(await removeEMIPlanPayer(token, plan.id));
    } catch (error) {
      void fail(error, 'Unable to remove them from this EMI right now.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View>
      <TText className="mt-8 text-lg" style={{ fontFamily: Fonts.title, color: theme.text }}>
        Who pays
      </TText>

      <View
        testID="emi-payer-card"
        className="mt-4 rounded-[24px] border px-5 py-5"
        style={{ backgroundColor: theme.card, borderColor: theme.border }}>
        <View className="flex-row items-center gap-3">
          <View
            className="h-10 w-10 items-center justify-center rounded-full"
            style={{ backgroundColor: theme.secondary }}>
            <MaterialCommunityIcons name="account-outline" size={20} color={theme.text} />
          </View>
          <View className="min-w-0 flex-1">
            <TText
              className="text-base"
              numberOfLines={1}
              style={{ fontFamily: Fonts.title, color: theme.text }}>
              {payer.friend_name}
            </TText>
            <TText
              className="mt-0.5 text-xs"
              style={{
                fontFamily: Fonts.title,
                color:
                  payer.status === 'accepted'
                    ? theme.positive
                    : payer.status === 'declined'
                      ? theme.negative
                      : theme.muted,
              }}>
              {emiPayerStatusLine(payer)}
            </TText>
          </View>
        </View>

        <TText className="mt-4 text-sm" style={{ fontFamily: Fonts.body, color: theme.text }}>
          {emiTermsLine(payer)}
        </TText>
        <TText className="mt-1 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
          {formatMoney(payer.paid_amount)} of {formatMoney(payer.total_amount)} paid
          {payer.pending_amount > 0 ? ` · ${formatMoney(payer.pending_amount)} waiting on confirmation` : ''}
          {payer.owed_amount > 0 ? ` · ${formatMoney(payer.owed_amount)} owed now` : ''}
        </TText>

        {live && reachLine && payer.status !== 'declined' ? (
          <View className="mt-4 flex-row items-start gap-2">
            <MaterialCommunityIcons
              name="bell-off-outline"
              size={16}
              color={theme.warning}
              style={{ marginTop: 1 }}
            />
            <TText
              className="min-w-0 flex-1 text-xs"
              style={{ fontFamily: Fonts.body, color: theme.text }}>
              {reachLine}, so Finnri’s reminders don’t reach them.{' '}
              {canInvite
                ? `Send the invite link; it works for ${INVITE_LINK_LIFETIME}, and the request is waiting when they join.`
                : 'You can nudge them on WhatsApp from a month that is due.'}
            </TText>
          </View>
        ) : null}
        {payer.status === 'declined' ? (
          <TText className="mt-4 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            Nothing more is sent to {name}. Your own record stays. You can remove them, or ask again
            with Change.
          </TText>
        ) : null}

        {live ? (
          <View className="mt-4 flex-row flex-wrap gap-2">
            {canInvite ? (
              <EMIActionButton
                kind="primary"
                icon="share-variant-outline"
                label="Send invite link"
                onPress={() =>
                  void shareEMIInvite({
                    friendName: payer.friend_name,
                    title: plan.title,
                    monthlyAmount: payer.monthly_amount,
                    rest: rest && { amount: dueOpenAmount(rest), payBy: rest.pay_by },
                    link: payer.invite_url ?? '',
                  })
                }
              />
            ) : null}
            <EMIActionButton
              label={payer.status === 'declined' ? 'Change or ask again' : 'Change'}
              icon="pencil-outline"
              accessibilityLabel={`Change what ${name} pays`}
              onPress={onChange}
            />
            <EMIActionButton
              kind="deny"
              label="Remove"
              icon="account-remove-outline"
              accessibilityLabel={`Remove ${name} from this EMI`}
              busy={busy === 'remove'}
              onPress={() => void remove()}
            />
          </View>
        ) : paidOrPending > 0 || payer.owed_amount > 0 ? (
          <TText className="mt-4 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            Months already billed to {name} stay in your group with them.
          </TText>
        ) : null}
      </View>

      {payer.status === 'accepted' ? (
        <FriendEMIAdjustCard
          friendId={payer.friend_id}
          reloadKey={payer}
          onChanged={() => void onReload()}
        />
      ) : null}

      {payer.dues.length > 0 ? (
        <>
          <TText className="mt-8 text-lg" style={{ fontFamily: Fonts.title, color: theme.text }}>
            {name}’s months
          </TText>
          <View className="mt-4 gap-2">
            {payer.dues.map((due) => {
              const row = ownerDueRow(due, payer, payable);
              const hasActions = row.canRespond || row.canMarkReceived || row.canNudge;
              return (
                <View key={due.id} {...(reveal ? reveal.target(`due-${due.id}`) : {})}>
                  <EMIDueRow
                    testID={`emi-due-${due.id}`}
                    label={due.label}
                    amount={due.amount}
                    line={row.line}
                    tone={row.tone}
                    detail={row.detail}
                    {...adjusted.rowProps(due)}
                    highlighted={highlightDueId === due.id}>
                    {hasActions ? (
                      <>
                        {row.canRespond ? (
                          <>
                            <EMIActionButton
                              kind="deny"
                              icon="close-circle-outline"
                              label="Deny"
                              accessibilityLabel={`Deny ${name}'s payment for ${due.label}`}
                              disabled={Boolean(busy)}
                              busy={busy === `deny-${due.id}`}
                              onPress={() => void decide(due, 'deny')}
                            />
                            <EMIActionButton
                              kind="primary"
                              icon="check-circle-outline"
                              label="Confirm"
                              accessibilityLabel={`Confirm ${name}'s payment for ${due.label}`}
                              disabled={Boolean(busy)}
                              busy={busy === `confirm-${due.id}`}
                              onPress={() => void decide(due, 'confirm')}
                            />
                          </>
                        ) : null}
                        {row.canMarkReceived ? (
                          <EMIActionButton
                            kind={row.nudgeProminent ? 'outline' : 'primary'}
                            icon="hand-coin-outline"
                            label="Mark received"
                            accessibilityLabel={`Mark ${due.label} received`}
                            onPress={() => openPayment(due)}
                          />
                        ) : null}
                        {row.canNudge ? (
                          <EMIActionButton
                            kind={row.nudgeProminent ? 'primary' : 'outline'}
                            icon="whatsapp"
                            label="Nudge on WhatsApp"
                            accessibilityLabel={`Nudge ${name} on WhatsApp about ${due.label}`}
                            busy={busy === `nudge-${due.id}`}
                            onPress={() => void nudge(due)}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </EMIDueRow>
                </View>
              );
            })}
          </View>
        </>
      ) : null}

      <EMIPaymentSheet
        due={payingDue}
        side="owner"
        otherName={name}
        submitting={paying}
        error={payError}
        onClose={() => {
          if (!paying) setPayingDue(null);
        }}
        onSubmit={(input) => void submitReceived(input)}
      />
    </View>
  );
}

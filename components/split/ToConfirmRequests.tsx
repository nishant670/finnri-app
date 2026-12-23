import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { SplitListCard } from '@/components/split/primitives/SplitChrome';
import { AvatarCircle } from '@/components/split/primitives/SplitPrimitives';
import { formatBalance } from '@/components/split/split-utils';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
import { GroupHeader } from '@/components/ui/theme-primitives';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { PaymentClaim } from '@/lib/split-share';
import {
  SETTLEMENT_PAYMENT_MODES,
  settlementPaymentPhrase,
  type SettlementDecision,
  type SplitSettlement,
} from '@/lib/splits';

/** How many requests show before "See all". */
const VISIBLE_REQUESTS = 3;

type RequestAction = { label: string; accessibilityLabel: string; onPress: () => void };

type ConfirmRequest = {
  key: string;
  who: string;
  /** Line one: who and how much. */
  title: string;
  /** Line two: how and where. */
  meta: string;
  /** What the payer wrote: one line, in full once the "?" is open. */
  note?: string;
  /** Behind the "?": the claim in a sentence, then what each answer does. */
  claim: string;
  explanation: string;
  /** Names the "?" to a screen reader. */
  aboutLabel: string;
  busy: boolean;
  decline: RequestAction;
  accept: RequestAction;
  /** A third, rarer answer, kept behind the "?" with the words that explain it. */
  already?: RequestAction;
};

/**
 * "I've paid", tapped by a friend on their private link (B5). Unlike a
 * settlement request it has not moved the balance: nothing counts until the
 * user sees the money and records it. So the row keeps "says".
 */
const claimRequest = (
  claim: PaymentClaim,
  busy: boolean,
  onDecide: (claim: PaymentClaim, decision: 'record' | 'dismiss') => void
): ConfirmRequest => {
  const who = claim.friend?.name?.trim() || 'A friend';
  const amount = formatBalance(claim.amount);
  return {
    key: `payment-claim-${claim.id}`,
    who,
    title: `${who} says they paid you ${amount}`,
    meta: 'By UPI link · not counted yet',
    claim: `${amount} by UPI, from the link you sent.`,
    explanation: 'Not counted yet. Record it once you see the money in your UPI app or bank.',
    aboutLabel: `About the ${amount} payment from ${who}`,
    busy,
    decline: {
      label: 'Not received',
      accessibilityLabel: `Not received: ${amount} from ${who}`,
      onPress: () => onDecide(claim, 'dismiss'),
    },
    accept: {
      label: 'Record it',
      accessibilityLabel: `Record ${amount} from ${who}`,
      onPress: () => onDecide(claim, 'record'),
    },
  };
};

/**
 * A settlement is written from its author's side, so the direction has to be
 * turned around before it is read back to the person being asked about it.
 * `friend_paid_user` is the author saying *you* paid *them*, and that one
 * keeps "says" on the row too: it is about something the reader did.
 */
const settlementWords = (settlement: SplitSettlement, who: string, amount: string) => {
  // How it was paid is what the reader checks the claim against — their UPI
  // app, their bank statement, the cash they handed over.
  const phrase = settlementPaymentPhrase(settlement.payment_mode);
  const how = phrase ? ` ${phrase}` : '';
  if (settlement.direction === 'friend_paid_user') {
    return {
      title: `${who} says you paid them ${amount}`,
      claim: `${who} says you paid them ${amount}${how}.`,
    };
  }
  if (settlement.direction === 'user_paid_friend') {
    return { title: `${who} paid you ${amount}`, claim: `${who} says they paid you ${amount}${how}.` };
  }
  return {
    title: `${who} recorded a settlement of ${amount}`,
    claim: `${who} recorded a settlement of ${amount}${how}.`,
  };
};

const settlementRequest = (
  settlement: SplitSettlement,
  busy: boolean,
  onDecide: (settlement: SplitSettlement, decision: SettlementDecision) => void
): ConfirmRequest => {
  const who = settlement.recorded_by_name?.trim() || 'Someone';
  const amount = formatBalance(settlement.amount);
  const { title, claim } = settlementWords(settlement, who, amount);
  // "Other", or a method nobody recorded, says nothing the reader can check.
  const method = settlementPaymentPhrase(settlement.payment_mode)
    ? SETTLEMENT_PAYMENT_MODES.find((mode) => mode.value === settlement.payment_mode)?.label
    : undefined;
  return {
    key: `settlement-request-${settlement.id}`,
    who,
    title,
    meta: [method, settlement.group_name].filter(Boolean).join(' · '),
    note: settlement.notes || undefined,
    claim,
    explanation:
      'It is already counted in your balance. Deny it and the balance goes back. Already recorded only if you saved this same payment yourself, so it counts once.',
    aboutLabel: `About this settlement: ${title}`,
    busy,
    decline: {
      label: 'Deny',
      accessibilityLabel: `Deny: ${title}`,
      onPress: () => onDecide(settlement, 'deny'),
    },
    accept: {
      label: 'Confirm',
      accessibilityLabel: `Confirm: ${title}`,
      onPress: () => onDecide(settlement, 'confirm'),
    },
    already: {
      label: 'Already recorded',
      accessibilityLabel: `Already recorded: ${title}`,
      onPress: () => onDecide(settlement, 'already_recorded'),
    },
  };
};

/**
 * The payments waiting on the reader, at the top of the Splits screen.
 *
 * Deliberately not left to the activity feed. A settlement moves both ledgers,
 * and until it had a second side the person it named was never asked and never
 * told — the only record was one line among every expense, friend and group
 * they had ever added, worded from the other person's point of view. A prompt
 * that has to be gone looking for is not a prompt.
 */
export function ToConfirmRequests({
  claims,
  decidingClaimId,
  onDecideClaim,
  settlements,
  decidingSettlementId,
  onDecideSettlement,
}: {
  claims: PaymentClaim[];
  /** The claim or settlement a decision is in flight for, so its buttons can lock. */
  decidingClaimId: number | null;
  onDecideClaim: (claim: PaymentClaim, decision: 'record' | 'dismiss') => void;
  settlements: SplitSettlement[];
  decidingSettlementId: number | null;
  onDecideSettlement: (settlement: SplitSettlement, decision: SettlementDecision) => void;
}) {
  const theme = useThemeTokens().colors;
  const reveal = useScrollReveal();
  const [showAll, setShowAll] = useState(false);

  const requests = [
    ...claims.map((claim) => claimRequest(claim, decidingClaimId === claim.id, onDecideClaim)),
    ...settlements.map((settlement) =>
      settlementRequest(settlement, decidingSettlementId === settlement.id, onDecideSettlement)
    ),
  ];
  if (requests.length === 0) return null;
  const visible = showAll ? requests : requests.slice(0, VISIBLE_REQUESTS);

  return (
    <View testID="split-to-confirm">
      <GroupHeader label={`To confirm · ${requests.length}`} />
      <SplitListCard>
        {visible.map((request, index) => (
          <RequestRow key={request.key} request={request} divider={index > 0} />
        ))}
        {requests.length > VISIBLE_REQUESTS ? (
          <PressableView
            accessibilityRole="button"
            accessibilityState={{ expanded: showAll }}
            accessibilityLabel={
              showAll ? 'Show fewer payments to confirm' : `See all ${requests.length} payments to confirm`
            }
            onPress={() => {
              if (!showAll) reveal?.expect(requests[VISIBLE_REQUESTS].key, { align: 'end' });
              setShowAll(!showAll);
            }}
            style={[styles.seeAll, { borderTopColor: theme.border }]}
            pressedStyle={styles.pressed}>
            <ThemedText style={[styles.buttonLabel, { color: theme.text }]}>
              {showAll ? 'Show fewer' : `See all ${requests.length}`}
            </ThemedText>
          </PressableView>
        ) : null}
      </SplitListCard>
    </View>
  );
}

function RequestRow({ request, divider }: { request: ConfirmRequest; divider: boolean }) {
  const theme = useThemeTokens().colors;
  const motion = useMotion();
  const reveal = useScrollReveal();
  const [explained, setExplained] = useState(false);
  const { busy, decline, accept, already } = request;

  return (
    <View testID={request.key} {...reveal?.target(request.key)}>
      {divider ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
      <View style={styles.row}>
        <AvatarCircle label={request.who} size={36} />
        <View style={styles.body}>
          <View style={styles.head}>
            <View style={styles.text}>
              <ThemedText style={[styles.title, { color: theme.text }]}>{request.title}</ThemedText>
              {request.meta ? (
                <ThemedText tone="muted" style={styles.meta}>
                  {request.meta}
                </ThemedText>
              ) : null}
              {request.note ? (
                <ThemedText tone="muted" numberOfLines={explained ? undefined : 1} style={styles.meta}>
                  “{request.note}”
                </ThemedText>
              ) : null}
            </View>
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={request.aboutLabel}
              accessibilityState={{ expanded: explained }}
              onPress={() => {
                if (!explained) reveal?.expect(request.key, { align: 'end' });
                setExplained(!explained);
              }}
              style={styles.help}
              pressedStyle={styles.pressed}>
              <MaterialCommunityIcons name="help-circle-outline" size={20} color={theme.muted} />
            </PressableView>
          </View>

          {explained ? (
            <Animated.View entering={motion.revealEntering()} style={styles.explanation}>
              <ThemedText style={[styles.claim, { color: theme.text }]}>{request.claim}</ThemedText>
              <ThemedText tone="muted" style={styles.meta}>
                {request.explanation}
              </ThemedText>
            </Animated.View>
          ) : null}

          <View style={styles.actions}>
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={decline.accessibilityLabel}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={decline.onPress}
              style={[styles.button, { borderColor: theme.borderStrong, opacity: busy ? 0.6 : 1 }]}
              pressedStyle={styles.pressed}>
              <ThemedText style={[styles.buttonLabel, { color: theme.text }]}>{decline.label}</ThemedText>
            </PressableView>
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={accept.accessibilityLabel}
              accessibilityState={{ disabled: busy, busy }}
              disabled={busy}
              onPress={accept.onPress}
              style={[
                styles.button,
                { backgroundColor: theme.accent, borderColor: theme.accent, opacity: busy ? 0.6 : 1 },
              ]}
              pressedStyle={styles.pressed}>
              {busy ? (
                <ActivityIndicator size="small" color={theme.onAccent} />
              ) : (
                <ThemedText style={[styles.buttonLabel, { color: theme.onAccent }]}>{accept.label}</ThemedText>
              )}
            </PressableView>
          </View>

          {explained && already ? (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={already.accessibilityLabel}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={already.onPress}
              style={[styles.already, { opacity: busy ? 0.6 : 1 }]}
              pressedStyle={styles.pressed}>
              <MaterialCommunityIcons name="content-copy" size={16} color={theme.text} />
              <ThemedText style={[styles.buttonLabel, { color: theme.text }]}>{already.label}</ThemedText>
            </PressableView>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    height: 1,
    // Past the avatar, as on the list rows below.
    marginLeft: 62,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 10,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  help: {
    width: 40,
    height: 40,
    marginTop: -2,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  explanation: {
    gap: 4,
  },
  claim: {
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  // A minimum, not a height: with large text "Not received" takes two lines.
  button: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 22,
  },
  buttonLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  already: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  seeAll: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});

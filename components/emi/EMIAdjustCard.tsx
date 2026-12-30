import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EMIActionButton } from '@/components/emi/EMIDueRow';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  adjustmentLine,
  adjustmentTitle,
  answerEMIAdjustment,
  askEMIAdjustment,
  fetchEMIAdjustments,
  type EMIAdjustment,
} from '@/lib/emi-adjustments';
import { emiDayLabel, firstName } from '@/lib/emi-payer';
import { haptics } from '@/lib/haptics';

/**
 * Offers, asks for, answers and turns off adjusting two friends' EMIs against
 * each other. Draws itself: it says what the next month would come to.
 */
export function EMIAdjustCard({
  adjustment,
  onAnswered,
}: {
  adjustment: EMIAdjustment;
  /** The list after an answer. Months may have been adjusted at once. */
  onAnswered: (next: EMIAdjustment[]) => void;
}) {
  const { colors } = useThemeTokens();
  const { token } = useAuthStore();
  const dialog = useAppDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const name = firstName(adjustment.friend_name);
  const { status } = adjustment;

  const run = async (key: string, action: (token: string) => Promise<EMIAdjustment[]>) => {
    if (!token || busy) return;
    setBusy(key);
    try {
      const next = await action(token);
      haptics.saved();
      onAnswered(next);
    } catch (error) {
      haptics.rejected();
      void dialog.alert({
        title: 'That didn’t go through',
        message: getFriendlyErrorMessage(error, 'Unable to save that right now.'),
        tone: 'error',
      });
      // Somebody may have answered from the other phone: show what is true now.
      fetchEMIAdjustments(token).then(onAnswered, () => undefined);
    } finally {
      setBusy(null);
    }
  };

  const stop = async () => {
    const confirmed = await dialog.confirm({
      title: 'Stop adjusting your EMIs?',
      message: `Each of you pays your own EMI in full from the next month. Months already adjusted stay as they are, and ${name} is told.`,
      confirmLabel: 'Stop adjusting',
      cancelLabel: 'Keep it on',
      tone: 'warning',
    });
    if (confirmed) await run('end', (auth) => answerEMIAdjustment(auth, adjustment.id, 'end'));
  };

  return (
    <View
      testID="emi-adjust-card"
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <MaterialCommunityIcons name="swap-horizontal" size={20} color={colors.accentText} />
        <ThemedText style={[styles.title, { color: colors.text }]}>
          {adjustmentTitle(adjustment)}
        </ThemedText>
      </View>
      <ThemedText style={[styles.body, { color: colors.text }]}>{adjustmentLine(adjustment)}</ThemedText>
      {status === 'available' || status === 'waiting' ? (
        <ThemedText style={[styles.note, { color: colors.muted }]}>
          {adjustment.ask_again_on
            ? `${name} said no for now. You can ask again from ${emiDayLabel(adjustment.ask_again_on)}.`
            : 'Finnri does it every month, and reminds only for the difference. No money moves, and either of you can undo a month or turn it off.'}
        </ThemedText>
      ) : null}
      {status === 'available' && adjustment.ask_again_on ? null : (
        <View style={styles.actions}>
          {status === 'available' ? (
            <EMIActionButton
              kind="primary"
              label={`Ask ${name} to adjust`}
              busy={busy === 'ask'}
              onPress={() => void run('ask', (auth) => askEMIAdjustment(auth, adjustment.friend_id))}
            />
          ) : status === 'waiting' ? (
            <>
              <EMIActionButton
                label="Not now"
                accessibilityLabel="Not now: keep each EMI in full"
                disabled={Boolean(busy)}
                busy={busy === 'decline'}
                onPress={() =>
                  void run('decline', (auth) => answerEMIAdjustment(auth, adjustment.id, 'decline'))
                }
              />
              <EMIActionButton
                kind="primary"
                label="Adjust them"
                accessibilityLabel="Agree to adjust your EMIs"
                disabled={Boolean(busy)}
                busy={busy === 'accept'}
                onPress={() =>
                  void run('accept', (auth) => answerEMIAdjustment(auth, adjustment.id, 'accept'))
                }
              />
            </>
          ) : status === 'asked' ? (
            <EMIActionButton
              label="Take it back"
              accessibilityLabel="Take back this request"
              busy={busy === 'end'}
              onPress={() => void run('end', (auth) => answerEMIAdjustment(auth, adjustment.id, 'end'))}
            />
          ) : (
            <EMIActionButton label="Stop adjusting" busy={busy === 'end'} onPress={() => void stop()} />
          )}
        </View>
      )}
    </View>
  );
}

/**
 * The card for one friend, on screens that are about something else. Quiet
 * when there is nothing to adjust, and about failing: the screen it sits on
 * works without it.
 */
export function FriendEMIAdjustCard({
  friendId,
  reloadKey,
  onChanged,
}: {
  friendId?: number | null;
  /** Read again when this changes: pass what the screen itself reloads. */
  reloadKey?: unknown;
  /** An answer may have adjusted a month at once: the screen should reload. */
  onChanged?: () => void;
}) {
  const { token } = useAuthStore();
  const [list, setList] = useState<EMIAdjustment[]>([]);

  const load = useCallback(async () => {
    if (!token || !friendId) return;
    try {
      setList(await fetchEMIAdjustments(token));
    } catch {
      // An API from before this, or no signal: no card.
    }
  }, [friendId, token]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const adjustment = friendId ? list.find((item) => item.friend_id === friendId) : undefined;
  if (!adjustment) return null;
  return (
    <EMIAdjustCard
      adjustment={adjustment}
      onAnswered={(next) => {
        setList(next);
        onChanged?.();
      }}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 20,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { flex: 1, fontFamily: Fonts.title, fontSize: 15, lineHeight: 20 },
  body: { marginTop: 8, fontFamily: Fonts.body, fontSize: 14, lineHeight: 20 },
  note: { marginTop: 6, fontFamily: Fonts.body, fontSize: 12, lineHeight: 17 },
  actions: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

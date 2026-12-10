import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useLeakActions } from '@/hooks/use-leak-actions';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { deletePledge, type GoalPledge } from '@/lib/goals';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';
import {
  FINDING_ICONS,
  decideFinding,
  findingMonth,
  goalShareLine,
  lastClosedMonth,
  monthName,
  type MoneyCheckFinding,
} from '@/lib/money-check';

type GoalLeaksCardProps = {
  goalId: number;
  goalName: string;
  leaks: MoneyCheckFinding[];
  pledges: GoalPledge[];
  /** Reload the goal after a pledge, a set-aside or a dismissal. */
  onChanged: () => void;
};

/**
 * "Where your goal money went" (B4b, P1): last month's leaks that concern
 * this goal, each sized as a share of the goal's month (P4), with its one job
 * — pledge to spend less (a budget, P2) or set the freed money aside (P3) —
 * and the goal's pledges under them. Facts about what was logged, never
 * advice.
 */
export function GoalLeaksCard({ goalId, goalName, leaks, pledges, onChanged }: GoalLeaksCardProps) {
  const { colors } = useThemeTokens();
  const dialog = useAppDialog();
  const token = useAuthStore((state) => state.token);
  // The month the server checked, from the findings' own keys: the phone's
  // clock can be a day off India's around the 1st.
  const month =
    leaks.map(findingMonth).find((value): value is string => value != null) ?? lastClosedMonth();
  // Leaks already acted on here, hidden at once: a set-aside is dated this
  // month, so only the decision takes last month's prompt away, and a slow
  // or failed decision must not offer the same money twice.
  const [handled, setHandled] = useState<Set<string>>(() => new Set());
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const markDone = async (finding: MoneyCheckFinding, decision: 'fixed' | 'dismissed') => {
    if (!token) return;
    setHandled((current) => new Set(current).add(finding.key));
    setBusyKey(finding.key);
    const input = { key: finding.key, decision, month: findingMonth(finding) ?? month, finding };
    try {
      await decideFinding(token, input);
    } catch {
      // Once more; if that fails too the row stays hidden on this screen.
      await decideFinding(token, input).catch(() => undefined);
    } finally {
      setBusyKey(null);
    }
    onChanged();
  };

  const actions = useLeakActions({ onDone: (finding) => void markDone(finding, 'fixed') });

  const stopPledge = async (pledge: GoalPledge) => {
    if (!token) return;
    const stop = await dialog.confirm({
      title: `Stop the ${pledge.category} pledge?`,
      message: `It stops counting towards ${goalName}.`,
      confirmLabel: 'Stop pledge',
      destructive: true,
    });
    if (!stop) return;
    // Closing this one keeps the budget: deleting is the step to confirm.
    const deleteBudget = await dialog.confirm({
      title: `Delete the ${pledge.category} budget too?`,
      message: `It is ${formatMoney(pledge.limit_amount)} a month, with its alerts. Keep it and you can change it in Budgets.`,
      confirmLabel: 'Delete budget',
      cancelLabel: 'Keep budget',
      destructive: true,
    });
    const keep = !deleteBudget;
    try {
      await deletePledge(token, goalId, pledge.budget_id, keep);
      haptics.saved();
      onChanged();
    } catch (err) {
      await dialog.alert({
        title: 'Not changed',
        message: getFriendlyErrorMessage(err, 'Unable to stop this pledge.'),
        tone: 'error',
      });
    }
  };

  const shown = leaks.filter((leak) => !handled.has(leak.key));
  if (shown.length === 0 && pledges.length === 0) return null;

  return (
    <View>
      {shown.length > 0 ? (
        <>
          <ThemedText tone="muted" style={styles.sectionTitle}>
            Where your goal money went in {monthName(month)}
          </ThemedText>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {shown.map((leak, index) => (
              <View
                key={leak.key}
                testID={`goal-leak-${leak.key}`}
                style={[
                  styles.leak,
                  index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                ]}>
                <View style={styles.leakHead}>
                  <MaterialCommunityIcons
                    name={FINDING_ICONS[leak.kind] as never}
                    size={20}
                    color={colors.warning}
                  />
                  <View style={styles.flex}>
                    <ThemedText style={[styles.leakTitle, { color: colors.text }]}>
                      {leak.title}
                    </ThemedText>
                    {leak.body ? (
                      <ThemedText tone="muted" style={styles.small}>
                        {leak.body}
                      </ThemedText>
                    ) : null}
                    {goalShareLine(leak.goal_share, leak.body) ? (
                      <ThemedText style={[styles.small, styles.bold, { color: colors.text }]}>
                        {goalShareLine(leak.goal_share, leak.body)}
                      </ThemedText>
                    ) : null}
                  </View>
                  <ThemedText style={[styles.amount, { color: colors.text }]}>
                    {formatMoney(leak.amount)}
                  </ThemedText>
                </View>
                <View style={styles.actions}>
                  {leak.action.type === 'pledge' ? (
                    <Button
                      testID={`goal-leak-pledge-${leak.key}`}
                      label={
                        leak.action.suggested_amount > 0
                          ? `Pledge ${formatMoney(leak.action.suggested_amount)} a month`
                          : 'Pledge to cut it'
                      }
                      height={36}
                      accessibilityLabel={`Pledge to spend less: ${leak.title}`}
                      onPress={() => actions.pledge(leak)}
                    />
                  ) : null}
                  {leak.action.type === 'set_aside' ? (
                    <Button
                      testID={`goal-leak-set-aside-${leak.key}`}
                      label={`Set aside ${formatMoney(leak.action.amount)}`}
                      icon="piggy-bank-outline"
                      height={36}
                      accessibilityLabel={`Set aside ${formatMoney(leak.action.amount)} for ${goalName}`}
                      onPress={() => void actions.setAside(leak)}
                    />
                  ) : null}
                  <Button
                    label="Not now"
                    variant="outline"
                    height={36}
                    accessibilityLabel={`Not now: ${leak.title}`}
                    loading={busyKey === leak.key}
                    disabled={busyKey != null}
                    onPress={() => void markDone(leak, 'dismissed')}
                  />
                </View>
              </View>
            ))}
          </View>
          <ThemedText tone="muted" style={[styles.small, styles.hint]}>
            Based on what you logged.
          </ThemedText>
        </>
      ) : null}

      {pledges.length > 0 ? (
        <View style={shown.length > 0 ? styles.pledgesGap : null}>
          <ThemedText tone="muted" style={styles.sectionTitle}>
            Your pledges
          </ThemedText>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {pledges.map((pledge, index) => (
              <View
                key={pledge.budget_id}
                testID={`goal-pledge-${pledge.budget_id}`}
                style={[
                  styles.pledge,
                  index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                ]}>
                <View style={styles.flex}>
                  <ThemedText style={[styles.leakTitle, { color: colors.text }]}>
                    {pledge.category}: {formatMoney(pledge.pledge_amount)} less a month
                  </ThemedText>
                  <ThemedText tone="muted" style={styles.small}>
                    Budget {formatMoney(pledge.limit_amount)} ·{' '}
                    {formatMoney(pledge.spent_this_month)} spent this month
                  </ThemedText>
                </View>
                <Button
                  label="Stop"
                  variant="outline"
                  height={36}
                  accessibilityLabel={`Stop the ${pledge.category} pledge`}
                  onPress={() => void stopPledge(pledge)}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {actions.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  leak: {
    gap: 10,
    padding: 14,
  },
  leakHead: {
    flexDirection: 'row',
    gap: 10,
  },
  leakTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pledge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
  },
  pledgesGap: {
    marginTop: 14,
  },
  small: {
    fontSize: 12,
    lineHeight: 16,
  },
  bold: {
    fontWeight: '700',
  },
  hint: {
    marginTop: 6,
  },
});

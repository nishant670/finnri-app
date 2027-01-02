import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { SplitRowDivider } from '@/components/split/primitives/SplitChrome';
import { SplitGroupLead, SplitRow } from '@/components/split/rows/SplitRow';
import { SwipeActionRow } from '@/components/split/rows/SwipeActionRow';
import { ThemedText } from '@/components/themed-text';
import { formatBalance, groupBalanceAlertReached, summaryKindDisplay, zeroBalanceLabel } from '@/components/split/split-utils';
import { type SplitGroupSummary } from '@/components/split/split-types';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type SplitGroupCardProps = {
  summary: SplitGroupSummary;
  entranceIndex: number;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: () => void;
  onArchive: () => void;
  onOpen: () => void;
  /** The rule above the row: every row in the Groups card but the first. */
  divider?: boolean;
};

/**
 * One group as a row of the Groups card (board R33-Splits-Tab): its photo or
 * kind tile, its name, who owes whom under it, and the balance on the right —
 * the amount in ink, and under it the words in their colour: green when you're
 * owed, red when you owe.
 */
export function SplitGroupCard({
  summary,
  entranceIndex,
  isOpen,
  onOpenChange,
  onEdit,
  onArchive,
  onOpen,
  divider = false,
}: SplitGroupCardProps) {
  const theme = useThemeTokens().colors;
  const motion = useMotion();
  const { group, detailLines, roster, netBalance, billCount, latestBill } = summary;
  const kindConfig = summaryKindDisplay(summary);
  const memberNames = roster
    .filter((person) => !person.isViewer)
    .map((person) => person.name)
    .join(', ');
  const baseMeta =
    detailLines.length > 0
      ? detailLines.join(' · ')
      : latestBill
        ? `${billCount} bill${billCount === 1 ? '' : 's'} • last on ${latestBill.date}`
        : // The status already says "No expenses yet" when there are none, so
          // this line spends itself on the next thing the user needs.
          memberNames || 'Add members or the first expense';
  // The group is marked, as the alert's own copy promised, whenever a balance
  // in it is at or past the limit — not only in the notification.
  const alert = groupBalanceAlertReached(group)
    ? `Past the ${formatBalance(group.balance_alert_amount ?? 0)} alert`
    : null;

  return (
    <Animated.View entering={motion.rowEntering(entranceIndex)} layout={motion.reflow()}>
      {divider ? <SplitRowDivider /> : null}
      <SwipeActionRow
        open={isOpen}
        onOpenChange={onOpenChange}
        actions={
          group.viewer_can_manage
            ? [
                { label: 'Edit', icon: 'pencil-outline' as const, onPress: onEdit },
                {
                  label: 'Archive',
                  icon: 'archive-outline' as const,
                  tone: 'destructive' as const,
                  onPress: onArchive,
                },
              ]
            : []
        }>
        <SplitRow
          leading={<SplitGroupLead icon={kindConfig.icon} photoUri={group.photo_url || null} />}
          title={group.name}
          meta={
            alert ? (
              <ThemedText tone="muted" numberOfLines={1} variant="rowSub">
                <ThemedText variant="rowSub" style={[styles.alert, { color: theme.warning }]}>
                  {alert}
                </ThemedText>
                {` · ${baseMeta}`}
              </ThemedText>
            ) : (
              baseMeta
            )
          }
          amount={netBalance === 0 ? undefined : formatBalance(netBalance)}
          status={
            netBalance > 0
              ? "you're owed"
              : netBalance < 0
                ? 'you owe'
                : billCount > 0 && !memberNames
                  ? // Expenses with nobody else in the group are not settled;
                    // they are split as people join.
                    'waiting for people'
                  : zeroBalanceLabel({ hasActivity: billCount > 0 })
          }
          statusTone={netBalance > 0 ? 'positive' : netBalance < 0 ? 'negative' : 'muted'}
          chevron
          accessibilityLabel={`Open ${group.name}`}
          onPress={onOpen}
        />
      </SwipeActionRow>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  alert: {
    fontWeight: '700',
  },
});

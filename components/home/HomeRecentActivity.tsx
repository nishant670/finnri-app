import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Button } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { Card } from '@/components/ui/theme-primitives';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { PressableView } from '@/components/ui/PressableView';
import { ThemedText } from '@/components/themed-text';
import { Transaction } from '@/types/transaction';
import { TransactionItem } from '@/components/home/TransactionItem';
import { encodeFrame } from '@/hooks/use-shared-element';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { groupTransactionsBySection } from '@/lib/transactions';
import { toAmountString } from '@/lib/money';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type HomeRecentActivityProps = {
  isEntriesLoading: boolean;
  entriesError: string | null;
  hasTransactions: boolean;
  transactions: Transaction[];
  newTransactionId: string | null;
  isStealthMode: boolean;
  onRetry: () => void;
  onAddFirstEntry?: () => void;
};

/**
 * "Recent activity" with its "See all" link: the section's title on the left,
 * the link in ink with a chevron on the right (visual refresh, board
 * R25-A-Home). Not the shared `SectionHeader`, whose link is a different
 * weight and whose row is not a 44dp target.
 */
function RecentActivityHeader({ onSeeAll }: { onSeeAll?: () => void }) {
  const { colors } = useThemeTokens();

  return (
    <View style={styles.header}>
      <ThemedText accessibilityRole="header" variant="sectionTitle" style={[styles.heading, { color: colors.text }]}>
        Recent activity
      </ThemedText>
      {onSeeAll ? (
        <PressableView
          accessibilityRole="button"
          onPress={onSeeAll}
          hitSlop={10}
          style={styles.seeAll}
          pressedStyle={styles.pressed}>
          <ThemedText style={[styles.seeAllLabel, { color: colors.text }]}>See all</ThemedText>
          <LineIcon name="chev" size={16} color={colors.text} />
        </PressableView>
      ) : null}
    </View>
  );
}

/**
 * The card for "nothing here" and "did not load" (board R38-Home-States): a
 * round tile, a line and its reason, and one button under them.
 */
function ActivityNotice({
  icon,
  title,
  message,
  actionLabel,
  actionIcon,
  onAction,
}: {
  icon: LineIconName;
  title: string;
  message: string;
  actionLabel?: string;
  actionIcon?: 'plus';
  onAction?: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <Card inset style={styles.notice}>
      <View style={[styles.noticeTile, { backgroundColor: colors.sunk }]}>
        <LineIcon name={icon} size={21} color={colors.text} />
      </View>
      <ThemedText style={[styles.noticeTitle, { color: colors.text }]}>{title}</ThemedText>
      <ThemedText tone="muted" style={styles.noticeBody}>
        {message}
      </ThemedText>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          icon={actionIcon}
          height={44}
          onPress={onAction}
          style={styles.noticeButton}
        />
      ) : null}
    </Card>
  );
}

export function HomeRecentActivity({
  isEntriesLoading,
  entriesError,
  hasTransactions,
  transactions,
  newTransactionId,
  isStealthMode,
  onRetry,
  onAddFirstEntry,
}: HomeRecentActivityProps) {
  const router = useRouter();
  const themeTokens = useThemeTokens();
  const colors = themeTokens.colors;
  const motion = useMotion();

  if (isEntriesLoading) {
    return (
      <View>
        <RecentActivityHeader />
        <SkeletonFrame label="Loading activity" testID="home-activity-skeleton">
          <Card inset style={styles.listCard}>
            <SkeletonRows count={4} variant="list" carded={false} />
          </Card>
        </SkeletonFrame>
      </View>
    );
  }

  if (entriesError) {
    return (
      <ActivityNotice
        icon="refresh"
        title="Activity did not load"
        message={getFriendlyErrorMessage(entriesError, entriesError)}
        actionLabel="Try again"
        onAction={() => {
          // Retry everything the outage took down, not just the feed. The
          // month strip hides itself on failure rather than showing an
          // error, so without this it would stay missing until the next
          // time the screen regained focus.
          onRetry();
        }}
      />
    );
  }

  if (!hasTransactions) {
    return (
      <View>
        <RecentActivityHeader />
        <ActivityNotice
          icon="list"
          title="No activity yet"
          message="Your entries show up here."
          actionLabel={onAddFirstEntry ? 'Log an expense' : undefined}
          actionIcon="plus"
          onAction={onAddFirstEntry}
        />
      </View>
    );
  }

  const recentTransactions = transactions.slice(0, 5);
  const groupedRecentTransactions = groupTransactionsBySection(recentTransactions);
  // The stagger counts down the feed rather than restarting at every date
  // heading — see the same note on the full list in app/transactions/index.tsx.
  let rowsAbove = 0;

  return (
    <View>
      <RecentActivityHeader onSeeAll={() => router.push('/transactions')} />

      {/* One card, each day labelled inside it (board R3-Home). No day
          totals here: Home shows only the newest rows, so a total could add
          up rows that are not on screen, and the month card above already
          carries the number. The full list keeps them (P13, dropped 6 Nov). */}
      <Card inset style={styles.listCard}>
        {groupedRecentTransactions.map((group, groupIndex) => {
          const groupOffset = rowsAbove;
          rowsAbove += group.data.length;

          return (
            // Changing the month rewrites the feed under whatever survives it.
            <Animated.View
              key={group.title}
              layout={motion.reflow()}
              style={
                groupIndex > 0
                  ? { borderTopWidth: 1, borderTopColor: colors.border }
                  : undefined
              }>
              <View style={styles.dayLabel}>
                <ThemedText accessibilityRole="header" tone="muted" style={styles.dayLabelText}>
                  {group.title}
                </ThemedText>
              </View>
              {group.data.map((item, index) => {
                const isLastInSection = index === group.data.length - 1;
                return (
                  <TransactionItem
                    key={item.id}
                    title={item.name}
                    icon={item.icon}
                    category={item.category}
                    subtitle={item.accountName ?? item.mode ?? ''}
                    amount={Math.abs(item.amount)}
                    maskAmount={isStealthMode}
                    date={item.timeLabel ?? item.dateLabel ?? ''}
                    color={item.color}
                    bgColor={item.bgColor}
                    isIncome={item.entryType === 'income'}
                    unlinked={item.accountId == null}
                    variant="list"
                    isNew={item.id === newTransactionId}
                    entranceIndex={groupOffset + index}
                    showDivider={!isLastInSection}
                    onPress={(origin) => {
                      router.push({
                        pathname: '/entry/[id]',
                        params: {
                          id: item.id,
                          name: item.name,
                          category: item.category,
                          amount: toAmountString(Math.abs(item.amount)),
                          entryType: item.entryType ?? 'expense',
                          section: item.section,
                          mode: item.mode ?? '',
                          notes: item.notes ?? '',
                          merchant: item.merchant ?? '',
                          dateLabel: item.dateLabel ?? '',
                          rawDate: item.rawDate ?? '',
                          tag: item.tag ?? '',
                          // C9 — the feed's rows travel into detail the same
                          // way the transaction list's do.
                          ...(origin?.icon ? { originIcon: encodeFrame(origin.icon) } : {}),
                          ...(origin?.amount ? { originAmount: encodeFrame(origin.amount) } : {}),
                        },
                      });
                    }}
                  />
                );
              })}
            </Animated.View>
          );
        })}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  // 10 under whatever is above it: the feed's cards each leave 12.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginTop: -2,
    marginBottom: 2,
    marginHorizontal: 16,
  },
  heading: {
    letterSpacing: -0.1,
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
  },
  seeAllLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
  listCard: {
    padding: 0,
    overflow: 'hidden',
  },
  dayLabel: {
    height: 32,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 2,
  },
  dayLabelText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  // `padding` restated so it replaces Card's own.
  notice: {
    alignItems: 'center',
    padding: 16,
    paddingVertical: 20,
  },
  noticeTile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeTitle: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  noticeBody: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    textAlign: 'center',
  },
  noticeButton: {
    marginTop: 12,
    paddingLeft: 18,
    paddingRight: 18,
  },
});

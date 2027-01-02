import { StyleSheet, View } from 'react-native';

import { CategoryDonut } from '@/components/insights/CategoryDonut';
import { CARD_RADIUS, SectionHeader } from '@/components/ui/theme-primitives';
import { DashboardResponse } from '@/lib/insights';
import { openFilteredTransactions } from '@/lib/transaction-links';
import { RaisedCard } from './tab-kit';

/** Legend rows on the tab; Details names every category. */
const TOP_CATEGORIES = 4;

/**
 * "Spending breakdown" on the Insights tab: the donut over every category and
 * the top four by name. The rest, the merchants and the accounts are one tap
 * down, behind Details (cleaner screens, C7).
 */
export function SpendingAnalysisCard({
  dashboard,
  onDetails,
}: {
  dashboard: DashboardResponse;
  onDetails: () => void;
}) {
  if (dashboard.summary.total_spent <= 0) return null;
  return (
    <View>
      <SectionHeader title="Spending breakdown" actionLabel="Details" onAction={onDetails} />
      {/*
        The donut still draws its own older frame (a 1 px line, radius 16):
        it is shared with the breakdown screen, which has not been redrawn
        yet. Here it sits in the refresh's raised card, with that frame let
        out by its own line's width and cut off, so one card shows, not two.
      */}
      <RaisedCard>
        <View style={styles.clip}>
          <View style={styles.frameOut}>
            <CategoryDonut
              categories={dashboard.top_categories}
              totalSpent={dashboard.summary.total_spent}
              period={dashboard.period}
              legendLimit={TOP_CATEGORIES}
              onMore={onDetails}
              onSelectCategory={(category) =>
                openFilteredTransactions({
                  category,
                  startDate: dashboard.period.start,
                  endDate: dashboard.period.end,
                  type: 'Expense',
                })
              }
            />
          </View>
        </View>
      </RaisedCard>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    borderRadius: CARD_RADIUS - 1,
  },
  frameOut: {
    margin: -1,
  },
});

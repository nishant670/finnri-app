import { CategoryDonut } from '@/components/insights/CategoryDonut';
import { DashboardResponse } from '@/lib/insights';
import { openFilteredTransactions } from '@/lib/transaction-links';
import { SectionHeader } from './SectionHeader';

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
    <SectionHeader title="Spending breakdown" actionLabel="Details" onAction={onDetails}>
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
    </SectionHeader>
  );
}

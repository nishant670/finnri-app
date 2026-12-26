import { router, useFocusEffect, useLocalSearchParams, useScrollToTop } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyPeriodCard } from '@/components/insights/EmptyPeriodCard';
import { OverviewBand } from '@/components/insights/OverviewBand';
import { DateRange, PeriodPicker } from '@/components/insights/PeriodPicker';
import { InsightsSkeleton } from '@/components/insights/InsightsSkeleton';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { StateView } from '@/components/ui/StateView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useMoneyCheck } from '@/hooks/use-money-check';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { DashboardResponse, fetchDashboard } from '@/lib/insights';
import {
  periodIsEmptyButAccountIsNot,
  rangeForOverviewMonth,
  selectedMonthKey,
} from '@/lib/insights-periods';
import { subscribeTransactionsChanged } from '@/lib/transaction-events';
import { formatApiDate } from '@/lib/transactions';

import { MoneyCheckCard } from '@/components/insights/MoneyCheckCard';
import { InsightsHeader } from '@/components/insights/InsightsHeader';
import { InsightsUnlockProgressCard } from '@/components/insights/InsightsUnlockProgressCard';
import { Reflow } from '@/components/insights/Reflow';
import {
  AskLine,
  GlanceCard,
  QuickFacts,
  ReviewChips,
  StandsOut,
} from '@/components/insights/InsightsGlance';
import { SpendingAnalysisCard } from '@/components/insights/SpendingAnalysisCard';
import { getInsightLevel, getNeedsReview } from '@/lib/insight-summary';
import { isKeptWeek } from '@/lib/kept';
import { considerRatingPrompt } from '@/lib/rating-prompt';

const defaultRange = (): DateRange => {
  const current = new Date();
  return {
    start: new Date(current.getFullYear(), current.getMonth(), 1),
    end: current,
    label: current.toLocaleString('default', { month: 'long', year: 'numeric' }),
    preset: 'this_month',
  };
};

export default function InsightScreen() {
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const { token } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [currentRange, setCurrentRange] = useState<DateRange>(defaultRange);
  const { period: requestedPeriod } = useLocalSearchParams<{ period?: string }>();

  /**
   * Home's month strip taps through here and promises "the same period".
   *
   * This screen stays mounted as a tab, so whatever range was last picked
   * survives — land on it after choosing "Last 30 Days" and the numbers would
   * not be the ones the strip just showed. The param resets the range to the
   * month the strip was describing.
   */
  useFocusEffect(
    useCallback(() => {
      if (requestedPeriod === 'this_month') {
        setCurrentRange((range) => (range.preset === 'this_month' ? range : defaultRange()));
      }
    }, [requestedPeriod])
  );

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (!token) {
        setLoading(false);
        return;
      }
      if (!isRefresh) setLoading(true);
      setError(null);
      try {
        const start = currentRange.start ? formatApiDate(currentRange.start) : undefined;
        const end = currentRange.end ? formatApiDate(currentRange.end) : undefined;
        setDashboard(await fetchDashboard(token, start, end));
      } catch (loadError) {
        setError(getFriendlyErrorMessage(loadError, 'Unable to load insights.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentRange.end, currentRange.start, token]
  );

  useFocusEffect(
    useCallback(() => {
      void loadData(true);
    }, [loadData])
  );

  useEffect(
    () =>
      subscribeTransactionsChanged(() => {
        void loadData(true);
      }),
    [loadData]
  );

  const insightLevel = useMemo(() => (dashboard ? getInsightLevel(dashboard) : 0), [dashboard]);
  // Seeing money kept a week into the month is a good moment (PRD-5). Focus, not
  // mount: this tab stays mounted, and must not ask over another screen.
  const isGoodMoment =
    !error &&
    insightLevel >= 3 &&
    currentRange.preset === 'this_month' &&
    !!dashboard &&
    isKeptWeek(dashboard.summary);
  useFocusEffect(
    useCallback(() => (isGoodMoment ? considerRatingPrompt() : undefined), [isGoodMoment])
  );
  const reviewItems = useMemo(() => (dashboard ? getNeedsReview(dashboard) : []), [dashboard]);
  const overview = dashboard?.overview ?? null;
  /**
   * The state the whole tab used to have no answer for: a window with nothing
   * in it on an account that is full.
   *
   * It is not an edge case — it is where every account lands on the 1st of
   * every month, which is when somebody opens Insights to plan. Answering it
   * with the ordinary cards produced ₹0 four times over "Waiting for data": a
   * true description of the window, and a false one of the account.
   */
  const periodIsEmpty = periodIsEmptyButAccountIsNot(dashboard);
  // B4: always last month's, and not before there is enough logged to check.
  const moneyCheck = useMoneyCheck(insightLevel >= 2);

  const openSpendingAnalysis = () => {
    if (!dashboard) return;
    router.push({
      pathname: '/spending-analysis',
      params: {
        start: dashboard.period.start,
        end: dashboard.period.end,
        label: currentRange.label,
      },
    });
  };
  const windowStart = currentRange.start ?? new Date();
  const monthName = windowStart.toLocaleDateString('en-GB', { month: 'long' });
  const glanceHeading =
    currentRange.preset === 'this_month' ? `Spent in ${monthName} so far` : `Spent · ${currentRange.label}`;

  // The header is real on the way in, because it is real the whole time the
  // screen exists — a period label that arrives with the data would be the
  // chrome pretending it was also being fetched.
  if (loading && !dashboard) {
    return (
      <SafeAreaView
        className="flex-1"
        style={{ backgroundColor: theme.background }}
        edges={['top', 'left', 'right']}>
        <InsightsHeader
          rangeLabel={currentRange.label}
          refreshing={false}
          onPickPeriod={() => setPickerVisible(true)}
        />
        <InsightsSkeleton />
        {/* The header's period is live while the skeleton is up — choosing a
            different month is the one useful thing to do during the wait, and a
            control that opens nothing is worse than no control. */}
        <PeriodPicker
          visible={pickerVisible}
          onClose={() => setPickerVisible(false)}
          onSelect={setCurrentRange}
          currentRange={currentRange}
        />
      </SafeAreaView>
    );
  }

  if (!dashboard) {
    return (
      <View className="flex-1 justify-center" style={{ backgroundColor: theme.background }}>
        <StateView
          icon={error ? 'wifi-off' : 'chart-box-outline'}
          title={error ? 'Insights did not load' : 'No insights yet'}
          message={error || 'Capture a transaction to start seeing insights.'}
          actionLabel="Try again"
          onAction={() => void loadData()}
        />
      </View>
    );
  }

  return (
    <SafeAreaView
      className="flex-1"
      style={{ backgroundColor: theme.background }}
      edges={['top', 'left', 'right']}>
      <InsightsHeader
        rangeLabel={currentRange.label}
        refreshing={loading}
        onPickPeriod={() => setPickerVisible(true)}
      />

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 4,
          paddingBottom: 110,
          gap: 16,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData(true);
            }}
            tintColor={theme.muted}
          />
        }>
        {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

        {/* An empty period (every 1st of the month) leads with what is still
            true: last month's check, and the months to go back to. With a
            period to read, the check is a row in "What stands out" and the
            months are in the period picker. */}
        {periodIsEmpty && moneyCheck ? <MoneyCheckCard check={moneyCheck} /> : null}
        {overview?.has_history && periodIsEmpty ? (
          <Reflow>
            <OverviewBand
              overview={overview}
              selectedMonth={selectedMonthKey(currentRange)}
              onSelectMonth={(month) => setCurrentRange(rangeForOverviewMonth(month))}
            />
          </Reflow>
        ) : null}

        {insightLevel <= 1 ? (
          <Reflow>
            <InsightsUnlockProgressCard
              count={
                dashboard.summary.lifetime_transaction_count ?? dashboard.summary.transaction_count
              }
            />
          </Reflow>
        ) : null}

        {periodIsEmpty && overview ? (
          <Reflow>
            <EmptyPeriodCard
              rangeLabel={currentRange.label}
              overview={overview}
              onOpenMonth={(month) => setCurrentRange(rangeForOverviewMonth(month))}
              onAddTransaction={() => router.push('/(tabs)')}
            />
          </Reflow>
        ) : null}

        {/* P29: the tab opens on the window at a glance and four quick facts. */}
        {insightLevel >= 2 && !periodIsEmpty ? (
          <>
            <Reflow>
              <GlanceCard
                dashboard={dashboard}
                heading={glanceHeading}
                keptSoFar={currentRange.preset === 'this_month'}
                onOpen={openSpendingAnalysis}
              />
            </Reflow>
            <Reflow>
              <QuickFacts dashboard={dashboard} />
            </Reflow>
          </>
        ) : null}

        {/* P30 + C7: the one list to look at. An entry to fix shows even
            before there is enough logged for patterns. */}
        {!periodIsEmpty && (insightLevel >= 2 || reviewItems.length > 0) ? (
          <Reflow>
            <StandsOut
              dashboard={dashboard}
              rangeLabel={currentRange.label}
              thisMonth={currentRange.preset === 'this_month'}
              check={moneyCheck}
              withPatterns={insightLevel >= 2}
            />
          </Reflow>
        ) : null}

        {insightLevel >= 2 && dashboard.summary.transaction_count > 0 ? (
          <Reflow>
            <SpendingAnalysisCard dashboard={dashboard} onDetails={openSpendingAnalysis} />
          </Reflow>
        ) : null}

        {insightLevel >= 2 ? (
          <Reflow>
            <View style={{ gap: 12 }}>
              <AskLine thisMonth={currentRange.preset === 'this_month'} />
              <ReviewChips />
            </View>
          </Reflow>
        ) : null}
      </ScrollView>

      <PeriodPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onSelect={setCurrentRange}
        currentRange={currentRange}
        overview={overview}
      />
    </SafeAreaView>
  );
}

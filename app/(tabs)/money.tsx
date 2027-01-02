import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountsPanel } from '@/components/money/AccountsPanel';
import { GoalsPanel } from '@/components/goals/GoalsPanel';
import { BudgetsPanel } from '@/components/money/BudgetsPanel';
import { MoneyOverview, type MoneyFullList } from '@/components/money/MoneyOverview';
import { isMoneySegment, type MoneySegment } from '@/components/money/MoneySegments';
import { SubscriptionsPanel } from '@/components/money/SubscriptionsPanel';
import { UpcomingPanel } from '@/components/money/UpcomingPanel';
import { ThemedText } from '@/components/themed-text';
import { RoundButton } from '@/components/ui/RoundButton';
import { TabHeader } from '@/components/ui/TabHeader';
import { TintedBlock, useBlockScroll } from '@/components/ui/TintedBlock';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

const toParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/** Old segment links still land: Upcoming and Recurring are now Bills & dues. */
const listForSegment = (segment: MoneySegment): MoneyFullList =>
  segment === 'upcoming' || segment === 'subscriptions' ? 'bills' : segment;

const LIST_TITLES: Record<MoneyFullList, string> = {
  bills: 'Bills & dues',
  budgets: 'Budgets',
  goals: 'Goals',
  accounts: 'Accounts',
};

/**
 * The tinted block behind the overview's top, as board R30-Money-Tab draws
 * it: 200 from the top of a phone with a 40 status bar, so 160 under it. It
 * holds the title and the upper part of the two figures.
 */
const OVERVIEW_BLOCK = 160;

/**
 * Everything that decides where money goes, in one tab.
 *
 * It opens on one overview (P17): what is due, what the cards owe, the budget
 * and the accounts. "See all" on a section opens its full list in place, with
 * a back chevron to the overview. Upcoming and Recurring are one list now,
 * "Bills & dues" (P18): what is due on top, the recurring payments under it.
 *
 * A link with `?segment=` (Manage accounts, a notification) opens that list.
 */
export default function MoneyScreen() {
  const router = useRouter();
  const colors = useThemeTokens().colors;
  const params = useLocalSearchParams<{
    segment?: string;
    /**
     * Opens the list with its add form up (the first-week recap's "Set a goal").
     * Any value; a fresh one each time, so a second tap with the list still
     * open runs again.
     */
    add?: string;
    /** `recurring` opens Bills & dues with the payments that look recurring already open. */
    review?: string;
    /** With `segment=accounts`: the group to show, such as `credit_cards`. */
    filter?: string;
    type?: string;
    name?: string;
    provider?: string;
    identifier?: string;
    color?: string;
  }>();
  const requestedSegment = toParam(params.segment);

  const [list, setList] = useState<MoneyFullList | null>(
    isMoneySegment(requestedSegment) ? listForSegment(requestedSegment) : null
  );

  // A push from elsewhere lands on this tab with a segment in the query rather
  // than remounting the screen, so the param has to be watched.
  /** Set by "+ Add" on the overview: the list opens with its form up. */
  const [startAdding, setStartAdding] = useState(false);
  const requestedAdd = toParam(params.add);
  useEffect(() => {
    if (!isMoneySegment(requestedSegment)) return;
    setList(listForSegment(requestedSegment));
    if (requestedAdd) setStartAdding(true);
  }, [requestedAdd, requestedSegment]);

  /** Counts the links that asked for the recurring review, so each one opens it. */
  const [reviewRequest, setReviewRequest] = useState(0);
  const requestedReview = toParam(params.review);
  useEffect(() => {
    if (requestedReview !== 'recurring') return;
    setList('bills');
    setReviewRequest((count) => count + 1);
    // Used once: a later link with the same address must be seen as new.
    router.setParams({ review: undefined });
    // The router is the same one every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedReview]);

  const openList = useCallback((next: MoneyFullList, add = false) => {
    setStartAdding(add);
    setList(next);
  }, []);

  const closeList = useCallback(() => {
    setList(null);
    setStartAdding(false);
    setReviewRequest(0);
    if (requestedSegment) router.setParams({ segment: undefined, add: undefined });
  }, [requestedSegment, router]);

  /** Bills & dues steps from a kind's list back to its tiles before closing. */
  const billsBack = useRef<(() => boolean) | null>(null);
  const backFromList = useCallback(() => {
    if (list === 'bills' && billsBack.current?.()) return;
    closeList();
  }, [closeList, list]);

  // Android's back takes a full list back to the overview before leaving.
  useFocusEffect(
    useCallback(() => {
      if (!list) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        backFromList();
        return true;
      });
      return () => subscription.remove();
    }, [backFromList, list])
  );

  return (
    <SafeAreaView
      className="flex-1"
      edges={['top', 'left', 'right']}
      style={{ backgroundColor: colors.background }}>
      {list === null ? (
        <MoneyHome
          onOpenList={openList}
          onAddTo={(next) => openList(next, true)}
          onTools={() => router.push('/tools')}
        />
      ) : (
        // A full list keeps the tab's plain header until its own drawing is built.
        <TabHeader title={LIST_TITLES[list]} onBack={backFromList} />
      )}
      {list === 'bills' && (
        <SubscriptionsPanel
          embedded
          startAdding={startAdding}
          reviewRequest={reviewRequest}
          backRef={billsBack}
          header={({ reload, version, add, open, committed }) => (
            <UpcomingPanel
              scroll={false}
              reloadKey={version}
              onChanged={reload}
              onOpenRecurring={open}
              onAddRecurring={add}
              committed={committed}
            />
          )}
        />
      )}
      {list === 'budgets' && <BudgetsPanel embedded startAdding={startAdding} />}
      {/* Keyed on the request so each "Set a goal" opens the form again. */}
      {list === 'goals' && <GoalsPanel key={requestedAdd ?? 'goals'} startAdding={startAdding} />}
      {list === 'accounts' && (
        <AccountsPanel
          requestedFilter={toParam(params.filter)}
          suggestedAccount={
            params.type
              ? {
                  type: params.type as import('@/lib/accounts').AccountType,
                  name: params.name,
                  provider: params.provider,
                  identifier: params.identifier,
                  color: params.color,
                }
              : undefined
          }
        />
      )}
    </SafeAreaView>
  );
}

/**
 * The tab as it opens: the tinted block, the title with its one button, and
 * the overview. The title stays put and has no background of its own; the
 * block behind it leaves with the page. It is mounted only while no list is
 * open, so coming back from a list starts the block and the page at the top
 * together.
 */
function MoneyHome({
  onOpenList,
  onAddTo,
  onTools,
}: {
  onOpenList: (list: MoneyFullList) => void;
  onAddTo: (list: Exclude<MoneyFullList, 'accounts'>) => void;
  onTools: () => void;
}) {
  const { scrollY, onScroll } = useBlockScroll();
  return (
    <>
      <TintedBlock height={OVERVIEW_BLOCK} line scrollY={scrollY} />
      <View style={styles.header}>
        <ThemedText accessibilityRole="header" numberOfLines={1} variant="tabTitle" style={styles.title}>
          Money
        </ThemedText>
        <RoundButton
          icon="tools"
          accessibilityLabel="Tools: calculators and Plan a purchase"
          onPress={onTools}
        />
      </View>
      <MoneyOverview onOpenList={onOpenList} onAddTo={onAddTo} onScroll={onScroll} />
    </>
  );
}

const styles = StyleSheet.create({
  // As `TabHeader` lays a tab's title out: 56 tall, 16 before the title, 10
  // after the 44 button so its 40 circle sits 12 from the edge.
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 10,
  },
  title: {
    flex: 1,
  },
});

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { AutopayReviewCard } from '@/components/home/AutopayReviewCard';
import { FirstWeekCard } from '@/components/home/FirstWeekCard';
import { FirstWeekInboxOffer } from '@/components/home/FirstWeekInboxOffer';
import { GetStartedCard, getStartedSteps } from '@/components/home/GetStartedCard';
import { GuestUpgradePrompt } from '@/components/home/GuestUpgradePrompt';
import { SmsInboxCard, useSmsWaitingCount } from '@/components/home/SmsInboxCard';
import { UpdateCard } from '@/components/home/UpdateCard';
import { AccountPromptCards } from '@/components/notifications/AccountPromptCards';
import { useAccountPrompts } from '@/components/notifications/useAccountPrompts';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { fetchAccounts } from '@/lib/accounts';
import { track } from '@/lib/analytics';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { useAppUpdateStore } from '@/lib/app-update';
import { fetchBudgets } from '@/lib/budgets';
import { fetchFirstWeek, firstWeekCard, type FirstWeek } from '@/lib/first-week';
import { GET_STARTED_MAX_ENTRIES, dismissGetStarted, isGetStartedDismissed } from '@/lib/get-started';
import {
  isGuestUpgradePromptSnoozed,
  shouldShowGuestUpgradePrompt,
  snoozeGuestUpgradePrompt,
} from '@/lib/guest-upgrade';
import { haptics } from '@/lib/haptics';
import {
  confirmSubscriptionOccurrence,
  fetchSubscriptionOccurrences,
  type SubscriptionOccurrence,
} from '@/lib/subscriptions';
import { loadTransactionPage } from '@/lib/transactions';

type SetUp = { hasAccount: boolean; hasBudget: boolean };

/**
 * The prompt cards that used to stack on Home, under "Needs you" in
 * Notifications (cleaner screens, C4, 17 Dec 2026): the update, the swipe
 * autopay card, bank texts, the first week, guest save and Finish setting up.
 * Home names the top one on its Needs-you line and opens this screen. The two
 * account prompts came from Money's Accounts list and are not on Home's line.
 *
 * It reads what it needs itself, so it is right however the screen was
 * reached (a push, the bell). A read that fails only hides its card.
 */
export function NeedsYouCards({
  onCount,
  onAutopayIds,
  onSeeAllAutopay,
  onChanged,
}: {
  /** How many cards show, for the section's count; first called once the reads are back. */
  onCount: (count: number) => void;
  /** The charges the swipe card holds, so the list does not repeat them. */
  onAutopayIds: (ids: number[]) => void;
  /** "1 of N · See all" on the swipe card: every charge, with Confirm all. */
  onSeeAllAutopay: () => void;
  /** An autopay was confirmed here; the notification list should re-read. */
  onChanged: () => void;
}) {
  const router = useRouter();
  const dialog = useAppDialog();
  const { token, user } = useAuthStore();
  const isGuest = !!user?.is_guest;
  const [autopay, setAutopay] = useState<SubscriptionOccurrence[]>([]);
  const [firstWeek, setFirstWeek] = useState<FirstWeek | null>(null);
  const [guestSnoozed, setGuestSnoozed] = useState(true);
  const [startDismissed, setStartDismissed] = useState(true);
  const [entryCount, setEntryCount] = useState<number | null>(null);
  const [setUp, setSetUp] = useState<SetUp | null>(null);
  const smsCount = useSmsWaitingCount();
  const accountPrompts = useAccountPrompts();
  const updateShows = useAppUpdateStore((state) => state.offer.kind === 'card');

  /**
   * Whether the first reads are back. Until then the count is not reported,
   * so the screen does not say "Nothing yet" over cards still on their way.
   */
  const [settled, setSettled] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!token) {
        setSettled(true);
        return undefined;
      }
      let active = true;
      const quiet = <T,>(read: Promise<T>, apply: (value: T) => void) =>
        read.then((value) => void (active && apply(value))).catch(() => undefined);

      const reads = [
        quiet(fetchSubscriptionOccurrences(token), setAutopay),
        quiet(fetchFirstWeek(token), setFirstWeek),
        Promise.all([isGuestUpgradePromptSnoozed(), isGetStartedDismissed()]).then(
          async ([snoozed, dismissed]) => {
            if (!active) return;
            setGuestSnoozed(snoozed);
            setStartDismissed(dismissed);
            const more: Promise<void>[] = [];
            // Both cards turn on how much is logged; neither is worth a read
            // once it has been put away.
            if ((isGuest && !snoozed) || !dismissed) {
              more.push(
                quiet(loadTransactionPage(token), (page) =>
                  setEntryCount(Math.max(page.total, page.transactions.length))
                )
              );
            }
            if (!dismissed) {
              more.push(
                quiet(Promise.all([fetchAccounts(token), fetchBudgets(token)]), ([accounts, budgets]) =>
                  setSetUp({
                    hasAccount: accounts.some((account) => account.type !== 'cash'),
                    hasBudget: budgets.length > 0,
                  })
                )
              );
            }
            await Promise.all(more);
          }
        ),
      ];
      void Promise.allSettled(reads).then(() => {
        if (active) setSettled(true);
      });
      return () => {
        active = false;
      };
    }, [isGuest, token])
  );

  const confirmAutopay = async (item: SubscriptionOccurrence) => {
    if (!token) throw new Error('Please sign in again.');
    try {
      await confirmSubscriptionOccurrence(token, item.id);
    } catch (error) {
      haptics.rejected();
      void dialog.alert({
        title: "Couldn't confirm it",
        message: getFriendlyErrorMessage(error, 'Check your connection and try again.'),
        tone: 'error',
      });
      throw error;
    }
    setAutopay((items) => items.filter((entry) => entry.id !== item.id));
    haptics.saved();
    onChanged();
  };

  const openCharge = (item: SubscriptionOccurrence, edit: boolean) =>
    router.push({
      pathname: '/entry/[id]',
      params: {
        id: String(item.entry_id),
        ...(edit ? { edit: '1', autopayOccurrence: String(item.id) } : {}),
      },
    });

  const showGuest =
    entryCount !== null &&
    shouldShowGuestUpgradePrompt({ isGuest, entryCount, isSnoozed: guestSnoozed });
  const showFirstWeek = !!firstWeekCard(firstWeek);
  const steps = useMemo(
    () =>
      setUp
        ? getStartedSteps({
            ...setUp,
            hasLock: !!user?.has_pin,
            firstWeekLog:
              firstWeek?.step === 'day1'
                ? { logged: firstWeek.entries, target: firstWeek.target }
                : null,
          })
        : [],
    [firstWeek, setUp, user?.has_pin]
  );
  // After the first entry and before the fifth: an empty Home shows the full
  // card itself, and a Home in use has outgrown it.
  const showGetStarted =
    !startDismissed &&
    entryCount !== null &&
    entryCount > 0 &&
    entryCount < GET_STARTED_MAX_ENTRIES &&
    steps.some((step) => !step.done);

  const count =
    autopay.length +
    (smsCount > 0 ? 1 : 0) +
    (showFirstWeek ? 1 : 0) +
    (showGuest ? 1 : 0) +
    (updateShows ? 1 : 0) +
    accountPrompts.count +
    (showGetStarted ? 1 : 0);
  useEffect(() => {
    if (settled && accountPrompts.ready) onCount(count);
  }, [accountPrompts.ready, count, onCount, settled]);
  const autopayKey = autopay.map((item) => item.id).join(',');
  useEffect(
    () => onAutopayIds(autopayKey ? autopayKey.split(',').map(Number) : []),
    [autopayKey, onAutopayIds]
  );

  if (count === 0) return null;

  return (
    <View testID="needs-you-cards">
      {/* First, as on Home's line. It stays put while it downloads: here it has a progress bar. */}
      <UpdateCard />
      <AutopayReviewCard
        items={autopay}
        onConfirm={confirmAutopay}
        onFix={(item) => openCharge(item, true)}
        onOpen={(item) => openCharge(item, false)}
        onSeeAll={onSeeAllAutopay}
      />
      <SmsInboxCard />
      <FirstWeekCard
        week={firstWeek}
        onPress={() => {
          track('first_week_step_tapped', firstWeek?.step);
          router.push('/first-week');
        }}
      />
      <FirstWeekInboxOffer visible={showFirstWeek} />
      {showGuest ? (
        <GuestUpgradePrompt
          entryCount={entryCount ?? 0}
          onUpgrade={() => router.push('/auth?mode=link')}
          onDismiss={() => {
            setGuestSnoozed(true);
            void snoozeGuestUpgradePrompt();
          }}
        />
      ) : null}
      <AccountPromptCards prompts={accountPrompts} />
      {showGetStarted ? (
        <GetStartedCard
          steps={steps}
          compact
          onDismiss={() => {
            setStartDismissed(true);
            void dismissGetStarted();
          }}
          onOpen={(step) => {
            if (step.key === 'log') {
              track('first_week_step_tapped', 'day1');
              // Home opens its add form for this, as the step on its own card does.
              router.navigate({
                pathname: '/(tabs)',
                params: { compose: 'manual', composeKey: String(Date.now()) },
              });
            } else if (step.key === 'accounts') router.push('/accounts/manage');
            else if (step.key === 'budget') router.push('/budgets');
            else router.push('/security');
          }}
        />
      ) : null}
    </View>
  );
}

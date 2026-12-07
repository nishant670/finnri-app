import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatRelativeDay } from '@/lib/datetime';
import { formatMoney } from '@/lib/money';
import type { SubscriptionOccurrence } from '@/lib/subscriptions';

/** Charges shown before "See all N"; the rest wait behind the toggle. */
export const AUTOPAY_REVIEW_PREVIEW = 3;

/**
 * What one autopay charge is, in words a person can check against their bank:
 * the name, the amount with its direction, and when and from where.
 */
export function describeAutopayCharge(item: SubscriptionOccurrence) {
  const entry = item.entry;
  const name = entry?.title?.trim() || item.subscription?.name?.trim() || 'Autopay payment';
  const isIncome = (entry?.type ?? item.subscription?.kind) === 'income';
  const amount = Number(entry?.amount ?? item.subscription?.amount ?? 0);
  const day = formatRelativeDay(entry?.date ?? item.due_date);
  const account = entry?.account?.name ?? item.subscription?.account?.name ?? null;
  const meta = [day, account ? (isIncome ? `to ${account}` : `from ${account}`) : null]
    .filter(Boolean)
    .join(' · ');
  return {
    name,
    isIncome,
    amountLabel: formatMoney(isIncome ? amount : -amount, { sign: 'always' }),
    meta,
  };
}

type AutopayReviewCardProps = {
  items: SubscriptionOccurrence[];
  /** The id being confirmed, or -1 while "Confirm all" runs. */
  busyId: number | null;
  onConfirm: (item: SubscriptionOccurrence) => void;
  onFix: (item: SubscriptionOccurrence) => void;
  onOpen: (item: SubscriptionOccurrence) => void;
  onConfirmAll: () => void;
};

/**
 * Home's list of charges autopay has already added (device feedback 8 Dec).
 *
 * It used to show one unnamed card for the first charge only: Confirm swapped
 * it for the next charge's identical card, so a tap looked like it did nothing,
 * and Fix it marked the charge handled before the transaction had even opened.
 * Each charge is now its own named row, and Fix it only opens the edit form;
 * the charge counts as fixed once that form is saved.
 */
export function AutopayReviewCard({
  items,
  busyId,
  onConfirm,
  onFix,
  onOpen,
  onConfirmAll,
}: AutopayReviewCardProps) {
  const theme = useThemeTokens().colors;
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;

  const shown = expanded ? items : items.slice(0, AUTOPAY_REVIEW_PREVIEW);
  const hidden = items.length - shown.length;
  const allIncome = items.every((item) => describeAutopayCharge(item).isIncome);
  const title =
    items.length === 1
      ? allIncome
        ? 'Income added for you'
        : 'Autopay added a payment'
      : `Autopay added ${items.length} payments`;
  const anyBusy = busyId !== null;

  return (
    <View
      className="mx-4 mb-3 rounded-2xl border p-4"
      style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <View className="flex-row items-start gap-3">
        <MaterialCommunityIcons name="bank-check" size={24} color={theme.accent} />
        <View className="flex-1">
          <ThemedText className="font-black">{title}</ThemedText>
          <ThemedText className="mt-1 text-xs opacity-60">
            {items.length === 1
              ? 'It is already in your transactions. Confirm it if it is right.'
              : 'They are already in your transactions. Confirm each one that is right.'}
          </ThemedText>
        </View>
      </View>

      {shown.map((item) => {
        const charge = describeAutopayCharge(item);
        const isBusy = busyId === item.id || busyId === -1;
        return (
          <View
            key={item.id}
            testID={`autopay-review-${item.id}`}
            className="mt-3 border-t pt-3"
            style={{ borderColor: theme.border }}>
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={`Open ${charge.name}, ${charge.amountLabel}`}
              onPress={() => onOpen(item)}
              pressedStyle={{ opacity: 0.6 }}
              className="flex-row items-start gap-3">
              <View className="flex-1">
                <ThemedText className="font-bold" numberOfLines={1}>
                  {charge.name}
                </ThemedText>
                {charge.meta ? (
                  <ThemedText className="mt-0.5 text-xs opacity-60" numberOfLines={1}>
                    {charge.meta}
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText
                className="font-bold"
                style={charge.isIncome ? { color: theme.positive } : undefined}>
                {charge.amountLabel}
              </ThemedText>
            </PressableView>
            <View className="mt-2 flex-row gap-2">
              <Button
                label="Confirm"
                height={36}
                loading={busyId === item.id}
                disabled={anyBusy && !isBusy}
                onPress={() => onConfirm(item)}
              />
              <Button
                label="Fix it"
                variant="outline"
                height={36}
                disabled={anyBusy}
                onPress={() => onFix(item)}
              />
            </View>
          </View>
        );
      })}

      {items.length > AUTOPAY_REVIEW_PREVIEW ? (
        <PressableView
          testID="autopay-review-toggle"
          accessibilityRole="button"
          onPress={() => setExpanded((value) => !value)}
          pressedStyle={{ opacity: 0.6 }}
          className="mt-3 self-start">
          <ThemedText className="text-sm font-bold" style={{ color: theme.accent }}>
            {hidden > 0 ? `See all ${items.length}` : 'Show fewer'}
          </ThemedText>
        </PressableView>
      ) : null}

      {items.length > 1 ? (
        <View className="mt-3 border-t pt-3" style={{ borderColor: theme.border }}>
          <Button
            label={`Confirm all ${items.length}`}
            variant="outline"
            height={36}
            loading={busyId === -1}
            disabled={anyBusy && busyId !== -1}
            onPress={onConfirmAll}
          />
        </View>
      ) : null}
    </View>
  );
}

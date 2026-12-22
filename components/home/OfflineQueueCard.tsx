import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoneyOrMask } from '@/lib/money';
import type { QueuedSave } from '@/lib/offline-queue';

/**
 * "₹1,250 in 3 saves" — what is waiting, never counted in Home's totals.
 * `hideAmount` (stealth mode on Home) masks the total and keeps the count.
 */
export const describeWaiting = (items: QueuedSave[], hideAmount = false) => {
  const total = items.reduce((sum, item) => sum + (Number(item.payload.amount) || 0), 0);
  const count = items.length;
  return `${formatMoneyOrMask(total, hideAmount, { sign: 'never' })} in ${count} ${count === 1 ? 'save' : 'saves'}`;
};

/**
 * Saves kept on this phone because Finnri didn't answer. They are not in the
 * totals or balances above until they are sent.
 */
export function OfflineQueueCard({
  items,
  isSending,
  onSendNow,
  onDiscard,
  onRetry,
  hideAmounts = false,
}: {
  items: QueuedSave[];
  isSending: boolean;
  onSendNow: () => void;
  onDiscard: (item: QueuedSave) => void;
  /** "Try again" on a save parked after repeated server errors. */
  onRetry: (item: QueuedSave) => void;
  /** Stealth mode: amounts are masked; counts and titles stay. */
  hideAmounts?: boolean;
}) {
  const colors = useThemeTokens().colors;
  const waiting = items.filter((item) => item.state === 'waiting');
  const refused = items.filter((item) => item.state === 'attention');
  const failed = items.filter((item) => item.state === 'failed');
  if (items.length === 0) return null;

  const label = (item: QueuedSave) =>
    `${formatMoneyOrMask(Number(item.payload.amount) || 0, hideAmounts, { sign: 'never' })}${
      item.payload.title ? ` · ${item.payload.title}` : ''
    }`;
  const action = (text: string, color: string, accessibilityLabel: string, onPress: () => void) => (
    <PressableView
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' }}
      pressedStyle={{ opacity: 0.6 }}>
      <ThemedText className="text-sm font-bold" style={{ color }}>
        {text}
      </ThemedText>
    </PressableView>
  );

  return (
    <View
      accessibilityLiveRegion="polite"
      className="mx-4 mb-3 gap-2 rounded-2xl border p-4"
      style={{ backgroundColor: colors.card, borderColor: colors.border }}>
      {waiting.length > 0 ? (
        <View className="flex-row items-center gap-3">
          <MaterialCommunityIcons name="cloud-upload-outline" size={20} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <ThemedText className="text-sm font-bold">Waiting to send</ThemedText>
            <ThemedText variant="caption" tone="muted">
              {describeWaiting(waiting, hideAmounts)} saved on this phone. Not in your totals until sent.
            </ThemedText>
          </View>
          {isSending ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel="Send waiting saves now"
              onPress={onSendNow}
              style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' }}
              pressedStyle={{ opacity: 0.6 }}>
              <ThemedText className="text-sm font-bold" style={{ color: colors.accentText }}>
                Send now
              </ThemedText>
            </PressableView>
          )}
        </View>
      ) : null}
      {refused.map((item) => (
        <View key={item.idempotencyKey} className="flex-row items-center gap-3">
          <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.negative} />
          <View style={{ flex: 1 }}>
            <ThemedText className="text-sm font-bold" numberOfLines={1}>
              {formatMoneyOrMask(Number(item.payload.amount) || 0, hideAmounts, { sign: 'never' })}
              {item.payload.title ? ` · ${item.payload.title}` : ''}{" wasn't saved"}
            </ThemedText>
            <ThemedText variant="caption" tone="muted" numberOfLines={2}>
              {item.message || 'Finnri refused this save.'}
            </ThemedText>
          </View>
          <PressableView
            accessibilityRole="button"
            accessibilityLabel={`Discard the ${item.payload.title || 'waiting'} save`}
            onPress={() => onDiscard(item)}
            style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' }}
            pressedStyle={{ opacity: 0.6 }}>
            <ThemedText className="text-sm font-bold" style={{ color: colors.negative }}>
              Discard
            </ThemedText>
          </PressableView>
        </View>
      ))}
      {failed.map((item) => (
        <View key={item.idempotencyKey} className="flex-row items-center gap-3">
          <MaterialCommunityIcons name="cloud-alert-outline" size={20} color={colors.negative} />
          <View style={{ flex: 1 }}>
            <ThemedText className="text-sm font-bold" numberOfLines={1}>
              {"Couldn't save "}
              {label(item)}
            </ThemedText>
            <ThemedText variant="caption" tone="muted" numberOfLines={2}>
              {item.message || "Finnri had a problem on its side."} Not in your totals.
            </ThemedText>
          </View>
          {isSending
            ? null
            : action(
                'Try again',
                colors.accent,
                `Try saving ${item.payload.title || 'this'} again`,
                () => onRetry(item)
              )}
          {action('Discard', colors.negative, `Discard the ${item.payload.title || 'failed'} save`, () =>
            onDiscard(item)
          )}
        </View>
      ))}
    </View>
  );
}

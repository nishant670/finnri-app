import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { Card } from '@/components/ui/theme-primitives';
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
 *
 * Visual refresh (board R38-Home-States, "Cards when something went wrong"):
 * one raised card for what waits, with Send now across it, and a card of its
 * own for each save that was refused or kept failing.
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
  /** The round tile, the line and its reason, and whatever sits at the row's end. */
  const row = (
    icon: LineIconName,
    tone: 'warning' | 'negative',
    title: ReactNode,
    detail: ReactNode,
    end?: ReactNode
  ) => (
    <View style={styles.row}>
      <View
        style={[
          styles.tile,
          { backgroundColor: tone === 'warning' ? colors.warningSurface : colors.negativeSurface },
        ]}>
        <LineIcon
          name={icon}
          size={21}
          color={tone === 'warning' ? colors.warning : colors.negative}
          strokeWidth={1.9}
        />
      </View>
      <View style={styles.text}>
        <ThemedText numberOfLines={2} style={[styles.title, { color: colors.text }]}>
          {title}
        </ThemedText>
        <ThemedText tone="muted" numberOfLines={3} style={styles.detail}>
          {detail}
        </ThemedText>
      </View>
      {end}
    </View>
  );

  return (
    <View accessibilityLiveRegion="polite" style={styles.stack}>
      {waiting.length > 0 ? (
        <Card inset style={styles.card}>
          {row(
            'clock',
            'warning',
            'Waiting to send',
            <>
              {describeWaiting(waiting, hideAmounts)} saved on this phone. Not in your totals until sent.
            </>
          )}
          <Button
            label="Send now"
            icon="refresh"
            height={44}
            loading={isSending}
            accessibilityLabel="Send waiting saves now"
            onPress={onSendNow}
            style={styles.across}
          />
        </Card>
      ) : null}
      {refused.map((item) => (
        <Card inset key={item.idempotencyKey} style={styles.card}>
          {row(
            'xc',
            'negative',
            <>
              {formatMoneyOrMask(Number(item.payload.amount) || 0, hideAmounts, { sign: 'never' })}
              {item.payload.title ? ` · ${item.payload.title}` : ''}{" wasn't saved"}
            </>,
            item.message || 'Finnri refused this save.',
            <Button
              label="Discard"
              variant="sunk"
              height={44}
              accessibilityLabel={`Discard the ${item.payload.title || 'waiting'} save`}
              onPress={() => onDiscard(item)}
              style={styles.end}
            />
          )}
        </Card>
      ))}
      {failed.map((item) => (
        <Card inset key={item.idempotencyKey} style={styles.card}>
          {row(
            'xc',
            'negative',
            <>
              {"Couldn't save "}
              {label(item)}
            </>,
            <>{item.message || 'Finnri had a problem on its side.'} Not in your totals.</>
          )}
          <View style={styles.actions}>
            {isSending ? null : (
              <Button
                label="Try again"
                icon="refresh"
                height={44}
                accessibilityLabel={`Try saving ${item.payload.title || 'this'} again`}
                onPress={() => onRetry(item)}
                style={styles.grow}
              />
            )}
            <Button
              label="Discard"
              variant="sunk"
              height={44}
              accessibilityLabel={`Discard the ${item.payload.title || 'failed'} save`}
              onPress={() => onDiscard(item)}
              style={isSending ? styles.grow : styles.end}
            />
          </View>
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 10,
    marginBottom: 12,
  },
  // `padding` restated so it replaces Card's own.
  card: {
    padding: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  detail: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  across: {
    marginTop: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  grow: {
    flex: 1,
  },
  end: {
    paddingLeft: 17,
    paddingRight: 17,
  },
});

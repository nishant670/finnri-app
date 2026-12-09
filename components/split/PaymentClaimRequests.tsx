import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { formatBalance } from '@/components/split/split-utils';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { PaymentClaim } from '@/lib/split-share';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * "I've paid", tapped by a friend on their private link (B5). Unlike a
 * settlement request it has not moved the balance: nothing counts until the
 * user sees the money and records it.
 */
export function PaymentClaimRequests({
  claims,
  decidingId,
  onDecide,
}: {
  claims: PaymentClaim[];
  decidingId: number | null;
  onDecide: (claim: PaymentClaim, decision: 'record' | 'dismiss') => void;
}) {
  const theme = useThemeTokens().colors;
  if (claims.length === 0) return null;

  return (
    <View className="mt-6 gap-3">
      {claims.map((claim) => {
        const busy = decidingId === claim.id;
        const name = claim.friend?.name?.trim() || 'A friend';
        return (
          <View
            key={claim.id}
            testID={`payment-claim-${claim.id}`}
            className="rounded-3xl border p-5"
            style={{ backgroundColor: theme.card, borderColor: theme.accent }}>
            <View className="flex-row items-center gap-3">
              <View
                className="h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: theme.secondary }}>
                <MaterialCommunityIcons name="cash-check" size={20} color={theme.accent} />
              </View>
              <TText
                className="flex-1 text-base"
                style={{ color: theme.text, fontFamily: Fonts.title }}>
                {name} says they paid you
              </TText>
            </View>
            <TText className="mt-4 text-base leading-6" style={{ color: theme.text }}>
              {formatBalance(claim.amount)} by UPI, from the link you sent.
            </TText>
            <TText className="mt-2 text-xs" style={{ color: theme.muted }}>
              Not counted yet. Record it once you see the money in your UPI app or bank.
            </TText>
            <View className="mt-5 flex-row gap-3">
              <PressableView
                accessibilityRole="button"
                accessibilityLabel={`Not received from ${name}`}
                disabled={busy}
                onPress={() => onDecide(claim, 'dismiss')}
                pressedStyle={{ opacity: 0.6 }}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-full border px-4"
                style={[styles.decision, { borderColor: theme.border, opacity: busy ? 0.6 : 1 }]}>
                <TText className="text-sm" style={{ color: theme.muted, fontFamily: Fonts.title }}>
                  Not received
                </TText>
              </PressableView>
              <PressableView
                accessibilityRole="button"
                accessibilityLabel={`Record ${formatBalance(claim.amount)} from ${name}`}
                disabled={busy}
                onPress={() => onDecide(claim, 'record')}
                pressedStyle={{ opacity: 0.8 }}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-full border px-4"
                style={[
                  styles.decision,
                  {
                    backgroundColor: theme.accent,
                    borderColor: theme.accent,
                    opacity: busy ? 0.6 : 1,
                  },
                ]}>
                {busy ? (
                  <ActivityIndicator color={theme.onAccent} />
                ) : (
                  <TText
                    className="text-sm"
                    style={{ color: theme.onAccent, fontFamily: Fonts.title }}>
                    Record it
                  </TText>
                )}
              </PressableView>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  decision: {
    minHeight: 48,
    paddingVertical: 12,
  },
});

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { countWaiting, subscribeSmsInbox } from '@/lib/sms-inbox';

/** How many bank texts wait in the inbox, kept current on focus and on change. */
export function useSmsWaitingCount() {
  const owner = useAuthStore((state) => state.user?.uuid ?? null);
  const [count, setCount] = useState(0);

  const refresh = useCallback(() => {
    if (!owner) {
      setCount(0);
      return;
    }
    void countWaiting(owner).then(setCount);
  }, [owner]);

  useFocusEffect(refresh);
  useEffect(() => subscribeSmsInbox(refresh), [refresh]);
  return count;
}

/**
 * "3 bank texts to review", only while the inbox has some (B7, R9). It sits
 * under "Needs you" in Notifications; Home names it on its Needs-you line.
 */
export function SmsInboxCard() {
  const { colors, shadows } = useThemeTokens();
  const router = useRouter();
  const count = useSmsWaitingCount();

  if (count === 0) return null;
  return (
    <PressableView
      accessibilityRole="button"
      accessibilityLabel={`${count} bank ${count === 1 ? 'text' : 'texts'} to review`}
      onPress={() => router.push({ pathname: '/sms-inbox', params: { from: 'home' } })}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}
      pressedStyle={styles.pressed}>
      <View style={[styles.tile, { backgroundColor: colors.soft }]}>
        <LineIcon name="sms" size={19} color={colors.accentInk} strokeWidth={1.9} />
      </View>
      <View style={styles.text}>
        <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
          {count} bank {count === 1 ? 'text' : 'texts'} to review
        </ThemedText>
        <ThemedText tone="muted" numberOfLines={1} style={styles.detail}>
          Nothing is saved until you keep it.
        </ThemedText>
      </View>
      <LineIcon name="chev" size={18} color={colors.muted} />
    </PressableView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 12,
    minHeight: 62,
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 24,
    borderWidth: 1,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  detail: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.7,
  },
});

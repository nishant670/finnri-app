import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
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
  const colors = useThemeTokens().colors;
  const router = useRouter();
  const count = useSmsWaitingCount();

  if (count === 0) return null;
  return (
    <PressableView
      accessibilityRole="button"
      accessibilityLabel={`${count} bank ${count === 1 ? 'text' : 'texts'} to review`}
      onPress={() => router.push({ pathname: '/sms-inbox', params: { from: 'home' } })}
      className="mx-4 mb-3 flex-row items-center gap-3 rounded-2xl border p-4"
      style={{ backgroundColor: colors.card, borderColor: colors.border }}
      pressedStyle={{ opacity: 0.7 }}>
      <MaterialCommunityIcons name="message-text-outline" size={20} color={colors.accent} />
      <View style={{ flex: 1 }}>
        <ThemedText className="text-sm font-bold">
          {count} bank {count === 1 ? 'text' : 'texts'} to review
        </ThemedText>
        <ThemedText variant="caption" tone="muted">
          Nothing is saved until you keep it.
        </ThemedText>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
    </PressableView>
  );
}

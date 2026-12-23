import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { smsAutoReadAvailable } from '@/lib/sms-auto-read';
import { firstWeekInboxOfferDone, markFirstWeekInboxOfferDone } from '@/lib/sms-inbox';

/**
 * The first week's one offer of the bank SMS inbox (B7, R9), under the
 * first-week card while it shows. Gone for good once tapped or dismissed.
 * Where this build can read bank texts (route A, Android), it offers that,
 * through the disclosure screen; elsewhere, pasting them in (route C).
 */
export function FirstWeekInboxOffer({ visible }: { visible: boolean }) {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const [done, setDone] = useState(true);

  useEffect(() => {
    let alive = true;
    void firstWeekInboxOfferDone().then((value) => alive && setDone(value));
    return () => {
      alive = false;
    };
  }, []);

  if (!visible || done) return null;

  const reads = smsAutoReadAvailable();
  const title = reads ? 'Let Finnri draft your bank payments' : 'Got bank texts? Paste them in';
  const body = 'Read free on your phone. Nothing is saved until you keep it.';

  const finish = () => {
    setDone(true);
    void markFirstWeekInboxOfferDone();
  };

  return (
    <View
      testID="first-week-inbox-offer"
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${body}`}
        onPress={() => {
          finish();
          router.push(
            reads
              ? '/sms-auto-read'
              : { pathname: '/sms-inbox', params: { from: 'first_week' } }
          );
        }}
        pressedStyle={{ opacity: 0.7 }}
        style={styles.main}>
        <MaterialCommunityIcons name="message-text-outline" size={20} color={colors.accent} />
        <View style={styles.text}>
          <ThemedText style={[styles.title, { color: colors.text }]}>{title}</ThemedText>
          <ThemedText tone="muted" style={styles.body}>
            {body}
          </ThemedText>
        </View>
      </PressableView>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel="Hide this suggestion"
        onPress={finish}
        pressedStyle={{ opacity: 0.6 }}
        hitSlop={8}
        style={styles.close}>
        <MaterialCommunityIcons name="close" size={18} color={colors.muted} />
      </PressableView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginHorizontal: 16,
    marginTop: -8,
    marginBottom: 16,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
  },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  body: { fontSize: 12, lineHeight: 16 },
  close: { padding: 8 },
});

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { firstWeekInboxOfferDone, markFirstWeekInboxOfferDone } from '@/lib/sms-inbox';

/**
 * The first week's one offer of the bank SMS inbox (B7, R9), under the
 * first-week card while it shows. Gone for good once tapped or dismissed.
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

  const finish = () => {
    setDone(true);
    void markFirstWeekInboxOfferDone();
  };

  return (
    <View testID="first-week-inbox-offer" style={[styles.row, { borderColor: colors.faint }]}>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel="Got bank texts? Paste them in. Read free on your phone."
        onPress={() => {
          finish();
          router.push({ pathname: '/sms-inbox', params: { from: 'first_week' } });
        }}
        pressedStyle={styles.pressed}
        style={styles.main}>
        <LineIcon name="sms" size={18} color={colors.accentInk} />
        <View style={styles.text}>
          <ThemedText style={[styles.title, { color: colors.text }]}>
            Got bank texts? Paste them in
          </ThemedText>
          <ThemedText tone="muted" style={styles.body}>
            Read free on your phone. Nothing is saved until you keep it.
          </ThemedText>
        </View>
      </PressableView>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel="Hide this suggestion"
        onPress={finish}
        pressedStyle={styles.pressed}
        style={styles.close}>
        <LineIcon name="x" size={16} color={colors.muted} />
      </PressableView>
    </View>
  );
}

const styles = StyleSheet.create({
  // A quiet dashed outline, not a card: it is a suggestion that can be waved off.
  row: {
    marginHorizontal: 16,
    marginTop: -8,
    marginBottom: 16,
    minHeight: 52,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  main: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  body: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});

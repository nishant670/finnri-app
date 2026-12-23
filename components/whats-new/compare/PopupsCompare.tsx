import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

import { HomeNow } from './HomeCompare';
import { Card, Line } from './parts';

/*
 * A budget getting close, before and after 1.11: a pop-up over Home, then a
 * line at the bottom and a dot on the bell. Delete once no bundled release
 * names `compare: 'popups'`.
 */

/** Up to 1.10: it stopped you until you answered. */
export function PopupsBefore() {
  const { colors } = useThemeTokens();
  return (
    <View>
      <HomeNow />
      <View style={styles.dim} />
      <View style={styles.dialog}>
        <Card gap={8}>
          <Line text="Food budget is close" bold />
          <Line text="₹6,125 of ₹7,000 this month" muted />
          <View style={styles.row}>
            <View style={[styles.button, { backgroundColor: colors.secondary }]}>
              <ThemedText style={[styles.tinyBold, { color: colors.text }]}>Later</ThemedText>
            </View>
            <View style={[styles.button, { backgroundColor: colors.accent }]}>
              <ThemedText tone="onAccent" style={styles.tinyBold}>
                View budgets
              </ThemedText>
            </View>
          </View>
        </Card>
      </View>
    </View>
  );
}

/** From 1.11: said in passing, and kept behind the bell. */
export function PopupsNow() {
  const { colors } = useThemeTokens();
  return (
    <View>
      <HomeNow alert />
      <View style={[styles.toast, { backgroundColor: colors.accent }]}>
        <ThemedText tone="onAccent" style={styles.toastText}>
          Food budget: 87% used
        </ThemedText>
        <ThemedText tone="onAccent" style={[styles.toastText, styles.link]}>
          View
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  dialog: { position: 'absolute', top: 130, left: 28, right: 28 },
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tinyBold: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  // Inside the 200dp phone top the picture is cut to.
  toast: {
    position: 'absolute',
    top: 360,
    alignSelf: 'center',
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  toastText: { fontSize: 13, lineHeight: 17, fontWeight: '700' },
  link: { textDecorationLine: 'underline' },
});

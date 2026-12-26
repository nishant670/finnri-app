import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

import { Card, Chip, Greeting, Line } from './parts';

/*
 * Home before and after the cleaner-Home change (1.10, app#248), drawn for
 * What's new (decision C13, board R22-WhatsNew). Both are small drawings in
 * the viewer's own colours with sample numbers, not screenshots: the old Home's
 * code is gone, so "Before" is frozen here, copied while it was still there.
 * Delete this file once no bundled release names `compare: 'home'`.
 */

function TapAndSpeak() {
  const { colors } = useThemeTokens();
  return (
    <Card gap={8}>
      <View style={styles.row}>
        <View style={[styles.mic, { backgroundColor: colors.accent }]}>
          <MaterialCommunityIcons name="microphone" size={18} color={colors.onAccent} />
        </View>
        <View style={styles.flex}>
          <Line text="Tap and speak" bold />
          <Line text="Talk the way you normally would." muted />
          <Line text={'“Paid 1200 rent by bank”'} />
        </View>
      </View>
      <View style={[styles.row, styles.split, { borderTopColor: colors.border }]}>
        <Line text="Type instead" muted />
        <Line text="Scan a bill" muted />
        <Line text="Add manually" muted />
      </View>
    </Card>
  );
}

/** Home as it opened up to 1.9: five lines of month, two pinned rows, then capture. */
export function HomeBefore() {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.screen}>
      <Greeting />
      <Card>
        <Line text="December so far" muted />
        <ThemedText style={[styles.amount, { color: colors.text }]}>₹24,500</ThemedText>
        <Line text="Kept so far ₹35,500 · 59% of your income" muted />
        <Line text="₹8,000 of it set aside, ₹5,000 invested" muted />
        <Line text="12% more than Nov 1–17" muted />
        <Line text="Food & Drinks ₹6,125 · most of your spend" muted />
      </Card>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Line text="Friends owe you ₹3,400" />
          </View>
          <Line text="Remind ›" bold />
        </View>
      </Card>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Line text="Goa trip  ·  On track" bold />
            <Line text="₹6,000 of ₹8,000 this month" muted />
          </View>
          <View style={[styles.button, { backgroundColor: colors.accent }]}>
            <ThemedText tone="onAccent" style={styles.tinyBold}>
              Set aside
            </ThemedText>
          </View>
        </View>
      </Card>
      <TapAndSpeak />
    </View>
  );
}

/** Home from 1.10: one line of month with two chips, capture, prompts, one Needs-you line. */
export function HomeNow({ alert = false }: { alert?: boolean }) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.screen}>
      <Greeting alert={alert} />
      <Card gap={8}>
        <View style={styles.baseline}>
          <ThemedText style={[styles.amount, { color: colors.text }]}>₹24,500</ThemedText>
          <Line text="spent in December" muted />
        </View>
        <View style={styles.row}>
          <Chip text="Friends owe ₹3,400" />
          <Chip text="Goa goal · 75%" />
        </View>
      </Card>
      <TapAndSpeak />
      <View style={styles.row}>
        <Chip text="Morning coffee" />
        <Chip text="Metro recharge" />
      </View>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Line text="Netflix ₹649" bold />
            <Line text="Added by autopay" muted />
          </View>
          <View style={[styles.button, { backgroundColor: colors.accent }]}>
            <ThemedText tone="onAccent" style={styles.tinyBold}>
              Confirm
            </ThemedText>
          </View>
        </View>
      </Card>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Line text="Recent activity" bold />
        </View>
        <Line text="See all ›" muted />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 14, gap: 10 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  split: { justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 8 },
  amount: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  tinyBold: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  mic: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  button: { height: 26, paddingHorizontal: 12, borderRadius: 13, justifyContent: 'center' },
});

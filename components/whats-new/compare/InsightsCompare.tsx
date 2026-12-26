import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

import { Card, Line } from './parts';

/*
 * Insights before and after 1.11's cleaner screens. Small drawings with sample
 * numbers, like HomeCompare: the old blocks' code is gone, so "Before" is
 * frozen here. Delete once no bundled release names `compare: 'insights'`.
 */

function Heading({ text, more }: { text: string; more?: string }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Line text={text} bold />
      </View>
      {more ? <Line text={`${more} ›`} muted /> : null}
    </View>
  );
}

function Spent() {
  const { colors } = useThemeTokens();
  return (
    <Card>
      <Line text="Spent in December so far" muted />
      <ThemedText style={[styles.amount, { color: colors.text }]}>₹24,500</ThemedText>
      <Line text="12% more than Nov 1–17" muted />
    </Card>
  );
}

/** One of the old blocks: its own card, words and button. */
function Block({ title, body, action }: { title: string; body: string; action: string }) {
  const { colors } = useThemeTokens();
  return (
    <Card>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Line text={title} bold />
          <Line text={body} muted />
        </View>
        <View style={[styles.button, { backgroundColor: colors.accent }]}>
          <ThemedText tone="onAccent" style={styles.tinyBold}>
            {action}
          </ThemedText>
        </View>
      </View>
    </Card>
  );
}

function Row({
  icon,
  text,
  last,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  text: string;
  last?: boolean;
}) {
  const { colors } = useThemeTokens();
  return (
    <View
      style={[
        styles.row,
        styles.listRow,
        last ? null : { borderBottomWidth: 1, borderBottomColor: colors.border },
      ]}>
      <MaterialCommunityIcons name={icon} size={18} color={colors.accent} />
      <View style={styles.flex}>
        <Line text={text} />
      </View>
      <MaterialCommunityIcons name="chevron-right" size={16} color={colors.muted} />
    </View>
  );
}

/** Up to 1.10: a separate card for everything Finnri noticed. */
export function InsightsBefore() {
  return (
    <View style={styles.screen}>
      <Spent />
      <Block title="Anything I’m missing?" body="2 things to look at" action="Check" />
      <Block title="Food budget" body="₹6,125 of ₹7,000" action="Adjust" />
      <Block title="Needs review" body="4 entries" action="Review" />
      <Block title="Looks recurring" body="Netflix ₹649" action="Track it" />
      <Block title="Unusual spending" body="Shoes ₹5,400" action="See" />
    </View>
  );
}

/** From 1.11: the same things as one short list. */
export function InsightsNow() {
  return (
    <View style={styles.screen}>
      <Spent />
      <Heading text="What stands out" more="All 5" />
      <Card gap={0}>
        <Row icon="target" text="Food budget is 87% used" />
        <Row icon="tag-outline" text="4 entries need a category" />
        <Row icon="alarm-light-outline" text="Unusual spending" last />
      </Card>
      <Heading text="Spending breakdown" more="Details" />
      <Card>
        <Line text="Food & Drinks · ₹6,125" />
        <Line text="Shopping · ₹5,400" />
        <Line text="Transport · ₹2,900" />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 14, gap: 10 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  listRow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  button: { height: 26, paddingHorizontal: 12, borderRadius: 13, justifyContent: 'center' },
  tinyBold: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
});

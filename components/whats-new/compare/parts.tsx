import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/* The pieces the before/after drawings share, in the viewer's own colours. */

/** `alert` puts the bell's dot on: something is waiting behind it. */
export function Greeting({ alert = false }: { alert?: boolean }) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.greeting}>
      <View style={[styles.logo, { backgroundColor: colors.accent }]}>
        <ThemedText tone="onAccent" style={styles.logoText}>
          F
        </ThemedText>
      </View>
      <View style={styles.flex}>
        <ThemedText tone="muted" style={styles.tiny}>
          Hey there,
        </ThemedText>
        <ThemedText style={[styles.name, { color: colors.text }]}>Nishant!</ThemedText>
      </View>
      <View style={[styles.askPill, { backgroundColor: colors.secondary }]}>
        <ThemedText style={[styles.tinyBold, { color: colors.text }]}>✦ Ask</ThemedText>
      </View>
      <View>
        <MaterialCommunityIcons name="bell-outline" size={18} color={colors.text} />
        {alert ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
      </View>
    </View>
  );
}

export function Card({ children, gap = 4 }: { children: ReactNode; gap?: number }) {
  const { colors } = useThemeTokens();
  return <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, gap }]}>{children}</View>;
}

export function Line({ text, bold, muted }: { text: string; bold?: boolean; muted?: boolean }) {
  const { colors } = useThemeTokens();
  return (
    <ThemedText tone={muted ? 'muted' : 'default'} style={[bold ? styles.smallBold : styles.small, muted ? null : { color: colors.text }]} numberOfLines={1}>
      {text}
    </ThemedText>
  );
}

export function Chip({ text }: { text: string }) {
  const { colors } = useThemeTokens();
  return (
    <View style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <ThemedText style={[styles.tinyBold, { color: colors.text }]} numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  greeting: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  logoText: { fontSize: 16, lineHeight: 20, fontWeight: '900' },
  name: { fontSize: 15, lineHeight: 19, fontWeight: '800' },
  askPill: { height: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 16, padding: 12 },
  tiny: { fontSize: 11, lineHeight: 14 },
  tinyBold: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  small: { fontSize: 12, lineHeight: 16 },
  smallBold: { fontSize: 13, lineHeight: 17, fontWeight: '700' },
  chip: { height: 26, paddingHorizontal: 8, borderRadius: 13, borderWidth: 1, justifyContent: 'center', flexShrink: 1 },
  dot: { position: 'absolute', top: 0, right: 0, width: 7, height: 7, borderRadius: 4 },
});

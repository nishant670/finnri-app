import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { currentBuild, markNotesDotSeen, markNotesSeen, readUnseenNotes } from '@/lib/app-update';
import type { WhatsNewRelease } from '@/lib/whats-new/releases';

/**
 * An update's notes, waiting behind the bell instead of opening over Home.
 * Seeing the row puts the bell's dot out; opening or closing it is the end of
 * it. The notes stay in About Finnri.
 */
export function WhatsNewRow({ onShown }: { onShown?: (shown: boolean) => void }) {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const [release, setRelease] = useState<WhatsNewRelease | null>(null);

  const show = useCallback(
    (next: WhatsNewRelease | null) => {
      setRelease(next);
      onShown?.(next !== null);
    },
    [onShown]
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const build = currentBuild();
      void readUnseenNotes(build).then((unseen) => {
        if (!active) return;
        show(unseen[0] ?? null);
        if (unseen.length > 0) void markNotesDotSeen(build);
      });
      return () => {
        active = false;
      };
    }, [show])
  );

  if (!release) return null;

  const finish = () => {
    show(null);
    void markNotesSeen(currentBuild());
  };
  const title = `What’s new in Finnri ${release.versionName}`;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <PressableView
        testID="whats-new-row"
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${release.headline}`}
        onPress={() => {
          finish();
          router.push({ pathname: '/whats-new', params: { version: String(release.versionCode) } });
        }}
        style={styles.open}
        pressedStyle={styles.pressed}>
        <View style={[styles.tile, { backgroundColor: colors.track }]}>
          <MaterialCommunityIcons name="creation" size={20} color={colors.text} />
        </View>
        <View style={styles.words}>
          <ThemedText style={styles.title}>{title}</ThemedText>
          <ThemedText tone="muted" numberOfLines={2} style={styles.headline}>
            {release.headline}
          </ThemedText>
        </View>
      </PressableView>
      <PressableView
        testID="whats-new-row-close"
        accessibilityRole="button"
        accessibilityLabel="Hide what’s new"
        onPress={finish}
        style={styles.close}
        pressedStyle={styles.pressed}>
        <MaterialCommunityIcons name="close" size={18} color={colors.muted} />
      </PressableView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingVertical: 12 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  headline: { fontSize: 13, lineHeight: 18 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});

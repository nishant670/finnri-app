import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useAppUpdateStore } from '@/lib/app-update';

/**
 * The update card at the top of Home's feed (board R15-Home-Update): a newer
 * build is ready, then its download, then Restart. Never a pop-up: it waits
 * for the person, and "hide for now" holds for three days.
 *
 * The text is the next build's headline from the API: this build can't know
 * what the next one contains.
 *
 * Visual refresh (board R37-Start-Updates, "Updates you can skip"): a raised
 * card with a round tile (soft with the download mark, sunk while it
 * downloads), a thin progress line, and 44dp buttons with the quiet one first.
 */
export function UpdateCard() {
  const router = useRouter();
  const { colors, shadows } = useThemeTokens();
  const offer = useAppUpdateStore((state) => state.offer);
  const download = useAppUpdateStore((state) => state.download);
  const startUpdate = useAppUpdateStore((state) => state.startUpdate);
  const restart = useAppUpdateStore((state) => state.restart);
  const dismiss = useAppUpdateStore((state) => state.dismiss);

  if (offer.kind !== 'card') return null;

  const named = offer.release?.versionName ? `Finnri ${offer.release.versionName}` : null;
  const downloading = download.phase === 'downloading';
  const downloaded = download.phase === 'downloaded';
  const percent = downloading ? Math.round(download.progress * 100) : 0;
  const title = downloaded
    ? `${named ?? 'A new Finnri'} is downloaded`
    : downloading
      ? `Downloading ${named ?? 'a new Finnri'}`
      : `${named ?? 'A new Finnri'} is ready`;
  /*
   * "What's new" describes the build on offer, and only the API knows what
   * that is. With no notes published for it, the page could only show this
   * build's own notes: the release the person already has, presented as the
   * one they're about to get. Better no button than the wrong notes.
   */
  const hasNotes = offer.release !== null;
  const body = downloaded
    ? 'Restart to finish. It takes a few seconds, and everything you’ve logged stays.'
    : downloading
      ? 'Keep using Finnri. We’ll tell you when it’s ready.'
      : download.phase === 'failed'
        ? 'The download didn’t finish. Check your connection and try again.'
        : (offer.release?.headline ?? 'New features and fixes are ready.');

  return (
    <View
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}
      accessibilityRole="summary"
      testID="update-card">
      <View style={styles.top}>
        <View style={[styles.tile, { backgroundColor: downloading ? colors.sunk : colors.soft }]}>
          <LineIcon
            name={downloaded ? 'refresh' : 'download'}
            size={21}
            color={downloading ? colors.text : colors.accentInk}
            strokeWidth={1.9}
          />
        </View>
        <View style={styles.text}>
          <ThemedText style={[styles.title, { color: colors.text }]}>{title}</ThemedText>
          <ThemedText tone="muted" style={styles.body}>
            {body}
          </ThemedText>
        </View>
        {!downloading && !downloaded ? (
          <PressableView
            onPress={() => void dismiss()}
            accessibilityRole="button"
            accessibilityLabel="Hide for now"
            style={styles.close}
            pressedStyle={styles.pressed}>
            <LineIcon name="x" size={18} color={colors.muted} />
          </PressableView>
        ) : null}
      </View>

      {downloading ? (
        <View style={styles.progressBlock}>
          <View
            style={[styles.track, { backgroundColor: colors.sunk }]}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}>
            <View style={[styles.fill, { backgroundColor: colors.accent, width: `${Math.max(percent, 3)}%` }]} />
          </View>
          <View style={styles.progressLine}>
            <ThemedText tone="muted" style={styles.caption}>
              Downloading in the background
            </ThemedText>
            <ThemedText style={[styles.caption, styles.bold, { color: colors.text }]}>{percent}%</ThemedText>
          </View>
        </View>
      ) : null}

      <View style={styles.actions}>
        {hasNotes ? (
          <Button
            variant="sunk"
            label="What’s new"
            height={44}
            style={styles.quiet}
            onPress={() => router.push({ pathname: '/whats-new', params: { version: String(offer.versionCode) } })}
          />
        ) : null}
        {downloaded ? (
          <PrimaryButton label="Restart" icon="restart" height={44} style={styles.action} onPress={restart} />
        ) : (
          <PrimaryButton
            label={downloading ? 'Downloading…' : 'Update'}
            icon="download-outline"
            height={44}
            style={styles.action}
            disabled={downloading}
            onPress={() => void startUpdate()}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderRadius: 24,
    padding: 14,
  },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  tile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '800' },
  body: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // Out to the card's corner: a 44dp target with an 18dp mark.
  close: { width: 44, height: 44, marginTop: -6, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  progressBlock: { marginTop: 12, gap: 6 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  progressLine: { flexDirection: 'row', justifyContent: 'space-between' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  bold: { fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  quiet: { paddingLeft: 18, paddingRight: 18 },
  action: { flex: 1 },
});

import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';

type ListStateProps = {
  icon: LineIconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
};

/**
 * The transactions list with nothing to show: nothing matches, nothing logged
 * yet, or the list did not load (board R29-Txn-List, "Nothing matches").
 *
 * Drawn straight on the page, not in a card: an 84 circle in the soft tint
 * inside a 10 ring of the halo, the line and its reason, and one quiet button.
 * The shared `StateView` still draws the older bordered card, so this screen
 * keeps its own.
 */
export function ListState({ icon, title, message, actionLabel, onAction }: ListStateProps) {
  const { colors } = useThemeTokens();
  // An error arrives as whatever the request threw; say it in plain words.
  const displayMessage = message ? getFriendlyErrorMessage(message, message) : null;

  return (
    <View style={styles.container}>
      <View style={[styles.ring, { backgroundColor: colors.halo }]}>
        <View style={[styles.circle, { backgroundColor: colors.soft }]}>
          <LineIcon name={icon} size={34} color={colors.accentInk} strokeWidth={1.7} />
        </View>
      </View>
      <ThemedText style={[styles.title, { color: colors.text }]}>
        {title}
      </ThemedText>
      {displayMessage ? (
        <ThemedText tone="muted" style={styles.message}>
          {displayMessage}
        </ThemedText>
      ) : null}
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          variant="soft"
          height={48}
          onPress={onAction}
          style={styles.button}
        />
      ) : null}
    </View>
  );
}

/** The ring is drawn outside the circle's own box, so the gaps round it give 10 back. */
const RING = 10;

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginTop: 36 - RING,
    marginHorizontal: 32,
  },
  ring: {
    width: 84 + RING * 2,
    height: 84 + RING * 2,
    borderRadius: 42 + RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 26 - RING,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  message: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  // The sides restated: the pill's own 12 is for a button stretched across a bar.
  button: {
    marginTop: 18,
    paddingLeft: 19,
    paddingRight: 19,
  },
});

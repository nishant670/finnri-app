import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { Shimmer } from '@/components/ui/Shimmer';
import { SkeletonFrame } from '@/components/ui/Skeleton';
import { getMoodIconName } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { categoryTile, categoryVisual } from '@/lib/categories';
import { haptics } from '@/lib/haptics';
import { formatMoneyOrMask } from '@/lib/money';
import { quickPromptIcon } from '@/lib/quick-prompts';
import { API_BASE_URL } from '@/lib/transactions';

export type QuickPrompt = {
  id: number;
  title: string;
  amount: number;
  /** "expense" or "income". Absent from servers older than the field. */
  type?: string;
  mode: string;
  category: string;
  /** The exact account to pay from; null means the default for `mode`. */
  account_id?: number | null;
  merchant?: string;
  tag?: string;
  notes?: string;
  icon: string;
};

export function QuickPrompts({
  onSelect,
  onAdd,
  onLongPress,
  hideAmounts = false,
  accounts,
}: {
  onSelect: (prompt: QuickPrompt) => void;
  onAdd: () => void;
  onLongPress: (prompt: QuickPrompt) => void;
  /** Stealth mode: the amount under each title is drawn as the mask. */
  hideAmounts?: boolean;
  /** To name the account a prompt pays from ("₹500 · Paytm"); without it, the mode. */
  accounts?: readonly { id: number; name: string }[];
}) {
  const theme = useThemeTokens();
  const { token } = useAuthStore();

  const [prompts, setPrompts] = useState<QuickPrompt[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPrompts = useCallback(async () => {
    if (!token) {
      setPrompts([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const resp = await fetch(`${API_BASE_URL}/v1/quick-prompts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        throw new Error('Unable to load quick prompts.');
      }
      const data = await resp.json();
      setPrompts(data);
    } catch (loadError) {
      setError(getFriendlyErrorMessage(loadError, 'Unable to load quick prompts.'));
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchPrompts();
  }, [fetchPrompts]);

  const canAddMore = prompts.length < 10;

  const { colors, shadows } = theme;
  const tileStyle = [
    styles.tile,
    { backgroundColor: colors.card, borderColor: colors.edge },
    shadows.raised,
  ];

  // Tiles only, and nothing until the user has one (cleaner screens, C2).
  if (!isLoading && !error && prompts.length === 0) return null;

  return (
    <View testID="quick-prompts" style={styles.section}>
      <ScrollView
        horizontal
        accessibilityLabel="Quick prompts"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}>
        {isLoading ? (
          // Tiles, not a spinner: the strip is a fixed-height row and a spinner
          // in it is the one place on Home that visibly resizes when its
          // content lands.
          <SkeletonFrame
            label="Loading quick prompts"
            testID="quick-prompts-skeleton"
            style={styles.skeleton}>
            {[0, 1, 2].map((tile) => (
              <Shimmer key={tile} width={170} height={TILE_HEIGHT} radius={20} index={tile * 2} />
            ))}
          </SkeletonFrame>
        ) : error ? (
          <PressableView
            accessibilityRole="button"
            onPress={() => void fetchPrompts()}
            style={[tileStyle, styles.retry]}
            pressedStyle={styles.pressed}>
            <LineIcon name="refresh" size={18} color={colors.negative} />
            <ThemedText tone="negative" style={styles.title}>
              Try again
            </ThemedText>
          </PressableView>
        ) : (
          prompts.map((item) => {
            const income = item.type === 'income';
            const tile = categoryTile(categoryVisual(item.category, item.type), theme.mode);
            const amount =
              item.amount > 0
                ? formatMoneyOrMask(item.amount, hideAmounts, { sign: income ? 'always' : 'never' })
                : '';
            const paidWith =
              (item.account_id != null
                ? accounts?.find((account) => account.id === item.account_id)?.name
                : undefined) || item.mode;
            return (
              <PressableView
                key={item.id}
                accessibilityRole="button"
                onPress={() => {
                  haptics.select();
                  onSelect(item);
                }}
                onLongPress={() => onLongPress(item)}
                style={tileStyle}
                pressedStyle={styles.pressed}>
                <View style={[styles.icon, { backgroundColor: tile.background }]}>
                  <MaterialCommunityIcons
                    // From the category, not the stored icon, so prompts saved
                    // under the old icon map draw the same glyph as their rows.
                    name={getMoodIconName(quickPromptIcon(item.category, item.type), theme.mood.iconStyle) as any}
                    size={22}
                    color={tile.foreground}
                  />
                </View>
                <View style={styles.text}>
                  <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
                    {item.title}
                  </ThemedText>
                  {amount || paidWith ? (
                    <ThemedText tone="muted" numberOfLines={1} style={styles.sub}>
                      {/* Money in wears its green plus; money out has no sign. */}
                      {amount && income ? (
                        <ThemedText style={[styles.sub, { color: colors.positive }]}>{amount}</ThemedText>
                      ) : (
                        amount
                      )}
                      {amount && paidWith ? ' · ' : ''}
                      {paidWith}
                    </ThemedText>
                  ) : null}
                </View>
              </PressableView>
            );
          })
        )}
        {!isLoading && !error && canAddMore && (
          <PressableView
            accessibilityRole="button"
            accessibilityLabel="New quick prompt"
            onPress={onAdd}
            style={[styles.newTile, { borderColor: colors.faint }]}
            pressedStyle={styles.pressed}>
            <LineIcon name="plus" size={18} color={colors.text} />
            <ThemedText style={[styles.title, { color: colors.text }]}>New</ThemedText>
          </PressableView>
        )}
      </ScrollView>
    </View>
  );
}

const TILE_HEIGHT = 60;
/** Room above the tiles, inside the strip, for their shadow. */
const SHADOW_ROOM = 14;

/**
 * A row of 60dp tiles, 16 in from the edge (visual refresh, board R25-A-Home):
 * the category's round tile, the prompt's name, and what it logs. The row
 * carries its own air above and below, so the tiles' shadow is not clipped by
 * the strip that scrolls them. The "Quick prompts" heading went with Round 22
 * (cleaner screens): the tiles say what they are.
 */
const styles = StyleSheet.create({
  // The air above is the feed's own gap, handed to the strip as padding.
  section: {
    marginTop: -SHADOW_ROOM,
  },
  row: {
    paddingTop: SHADOW_ROOM,
    paddingBottom: 12,
    paddingHorizontal: 16,
    gap: 10,
    alignItems: 'center',
  },
  skeleton: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    height: TILE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
    paddingRight: 16,
    borderRadius: 20,
    borderWidth: 1,
  },
  retry: {
    paddingLeft: 16,
    gap: 8,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    maxWidth: 180,
  },
  title: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  newTile: {
    height: TILE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  pressed: {
    opacity: 0.7,
  },
});

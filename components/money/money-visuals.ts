import type { MaterialCommunityIcons } from '@expo/vector-icons';

import type { LineIconName } from '@/components/ui/LineIcon';
import type { CategoryTintName } from '@/constants/theme';
import type { RecurringKind } from '@/lib/subscriptions';

type Visual = {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /**
   * The older look: a wash of this hue behind the glyph. The lists that have
   * not been redrawn yet still read it; the refresh reads `tint`.
   */
  hue: string;
  /** The refresh's tile for this kind (`CategoryTints`), where the boards draw one. */
  tint?: CategoryTintName;
  /** The refresh's drawn icon for this kind, where the boards draw one. */
  lineIcon?: LineIconName;
};

/**
 * One tile and icon per kind of thing on the Money tab. The tints and drawn
 * icons are the ones the boards give each kind (R41-Recurring, "Bills and
 * dues"). Recurring income is not drawn there, so it has neither and is shown
 * as money coming in.
 */
export const recurringVisuals: Record<RecurringKind, Visual> = {
  loan: { icon: 'bank-outline', hue: '#1E6FB8', tint: 'bills', lineIcon: 'bank' },
  subscription: { icon: 'calendar-sync-outline', hue: '#C2185B', tint: 'fun', lineIcon: 'film' },
  investment: { icon: 'chart-line', hue: '#16825D', tint: 'goal', lineIcon: 'trend' },
  bill: { icon: 'file-document-outline', hue: '#26A69A', tint: 'move', lineIcon: 'bill' },
  income: { icon: 'cash-plus', hue: '#2E7D32' },
};

export const cardVisual: Visual = { icon: 'credit-card-outline', hue: '#6A4BBC', tint: 'card', lineIcon: 'ccard' };
export const refundVisual: Visual = { icon: 'arrow-u-left-top', hue: '#16825D', lineIcon: 'refresh' };

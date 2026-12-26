import type { MaterialCommunityIcons } from '@expo/vector-icons';
import { create } from 'zustand';

/**
 * A brief line over whatever screen is up, drawn by `AppToastHost` in the root
 * layout. For news that belongs to a save but outlives the screen it was made
 * on: a repeat closes its own sheet as it saves. Home has its own save toast.
 */
export type AppToast = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** A tick unless set: a question must not look like something already done. */
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  /** How long it stays, when a line needs longer than usual to be answered. */
  dwellMs?: number;
};

type AppToastStore = { toast: (AppToast & { id: number }) | null };

let nextId = 1;

export const useAppToast = create<AppToastStore>(() => ({ toast: null }));

export const showAppToast = (toast: AppToast) => {
  useAppToast.setState({ toast: { ...toast, id: nextId++ } });
};

/** Takes down whatever is up, for a screen about to show a line of its own there. */
export const clearAppToast = () => useAppToast.setState({ toast: null });

/** Only the toast that asked to go: a newer one may have replaced it. */
export const hideAppToast = (id: number) => {
  if (useAppToast.getState().toast?.id === id) useAppToast.setState({ toast: null });
};

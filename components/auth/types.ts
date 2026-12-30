export type ScreenProps = {
  onContinue: (data?: any) => void;
  onSecondary?: () => void;
  onForgotPin?: () => void;
  isLoading?: boolean;
  errorMessage?: string | null;
  /** What the PIN pad is asking for; the lock screen's own words when absent. */
  title?: string;
  subtitle?: string;
  /** The bottom-left key: "Switch account" on the lock screen, "Cancel" in settings. */
  secondaryLabel?: string;
};

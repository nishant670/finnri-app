import { create } from 'zustand';

/**
 * What the home-screen widget and the quick-settings tile hand to Home, held
 * until the launch has settled.
 *
 * Why it can't live in Home's route params alone: every launch that starts the
 * React tree, whether a cold start or a fresh MainActivity in a live process,
 * mounts Home under the splash and then `router.replace`s it with `/(tabs)` or
 * `/lock` once the splash is done (`app/_layout.tsx`). A replace makes a new
 * route key, so the Home that received `?captureFile=` is thrown away a moment
 * later, along with its open review sheet and the read it already sent. On a
 * device: the widget's "Stop and review" landed on Home, "Reading your
 * recording…" ran, and then everything vanished. The read was still charged.
 *
 * So Home hands what it receives to this store, and only the Home that is still
 * there once the launch has settled takes it: the one after the replace, or
 * the one after the PIN screen.
 *
 * Module state, not persisted: it lives exactly as long as the JS runtime,
 * which is also how long the recording's cache file is worth anything.
 */
type LaunchHandoffState = {
  /**
   * False from the moment the root layout mounts until just before its splash
   * replaces Home. Home reads it once, at mount: only a Home born settled takes
   * a hand-off, because the one born before is always replaced.
   */
  settled: boolean;
  /** A widget recording waiting to be read. */
  captureUri: string | null;
  /** The last recording handed over, so the same file is never read (and paid for) twice. */
  lastCaptureUri: string | null;
  /** The widget's keyboard button: open the capture card with the cursor in it. */
  typingRequested: boolean;
};

export const useLaunchHandoff = create<LaunchHandoffState>(() => ({
  settled: false,
  captureUri: null,
  lastCaptureUri: null,
  typingRequested: false,
}));

/** The root layout mounted: a splash, and a replace, are on their way. */
export const beginLaunch = () => useLaunchHandoff.setState({ settled: false });

/**
 * The splash is about to replace Home; any Home mounted from now on is the one
 * that stays. A launch headed somewhere Home can't follow straight away (Welcome,
 * sign-in) drops what the widget handed over: sent after a sign-in minutes later,
 * a recording would be a paid read nobody was waiting for.
 */
export const settleLaunch = ({ toHome }: { toHome: boolean }) =>
  useLaunchHandoff.setState(
    toHome ? { settled: true } : { settled: true, captureUri: null, typingRequested: false }
  );

export const handOverCapture = (uri: string) => {
  if (!uri || useLaunchHandoff.getState().lastCaptureUri === uri) return;
  useLaunchHandoff.setState({ captureUri: uri, lastCaptureUri: uri });
};

/** Reading removes it, so a remounted Home never sends the same recording again. */
export const takeCapture = (): string | null => {
  const { captureUri } = useLaunchHandoff.getState();
  if (captureUri) useLaunchHandoff.setState({ captureUri: null });
  return captureUri;
};

export const requestTyping = () => useLaunchHandoff.setState({ typingRequested: true });

export const takeTypingRequest = (): boolean => {
  const { typingRequested } = useLaunchHandoff.getState();
  if (typingRequested) useLaunchHandoff.setState({ typingRequested: false });
  return typingRequested;
};

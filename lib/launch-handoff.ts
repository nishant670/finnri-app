import { create } from 'zustand';

/**
 * What the home-screen widget and the quick-settings tile hand to Home, held
 * until the launch has settled.
 *
 * Every launch that starts the React tree (a cold start, or a fresh MainActivity
 * in a live process) mounts Home under the splash with whatever the widget
 * sent (`?captureFile=` or `?compose=type`). Where that Home goes next depends
 * on who is opening the app (`app/_layout.tsx`):
 *
 * - **Home** (`/(tabs)`): the splash's `router.replace('/(tabs)')` is a no-op
 *   for a Home that is already showing. expo-router aims that REPLACE at the tab
 *   navigator, which ignores it, so this same Home stays and must take the
 *   recording. (Assuming it was replaced is what left app#180 reading nothing
 *   for anyone without a PIN.)
 * - **PIN screen** (`/lock`): the replace swaps the root stack's route, so the
 *   Home under the splash is unmounted, and with it any sheet or read it
 *   started. The launch settles only once the PIN screen is passed, and the
 *   Home it opens takes the recording.
 * - **Anywhere else** (Welcome, sign-in, an invite): what the widget handed
 *   over is dropped. Sent after a sign-in minutes later, possibly by somebody
 *   else, it would be a paid read nobody was waiting for.
 *
 * A widget tap that reaches the running app while the launch is unsettled (on
 * the PIN screen, say) is not routed to Home at all: `app/+native-intent.ts`
 * puts it straight into this store (`takeWidgetLink`), so Home never opens
 * over the PIN screen, and the Home that unlocking opens reads it.
 *
 * Home follows `settled` live and takes a hand-off only while it is true.
 * Signing out drops a held hand-off too (`clearAuth`), so a recording can never
 * be read under the next account.
 *
 * Module state, not persisted: it lives exactly as long as the JS runtime,
 * which is also how long the recording's cache file is worth anything.
 */
type LaunchHandoffState = {
  /**
   * False from the moment the root layout mounts until the launch knows Home is
   * the screen that stays (see above). While false, Home holds what it receives.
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

/** The root layout mounted: a splash, and a decision about where to go, are on their way. */
export const beginLaunch = () => useLaunchHandoff.setState({ settled: false });

/**
 * The launch is over. `toHome`: the Home that is (or is about to be) showing is
 * the one that stays, so it takes what is held. Otherwise the hand-off is
 * dropped: whoever ends up on Home did not just ask for it.
 */
export const settleLaunch = ({ toHome }: { toHome: boolean }) =>
  useLaunchHandoff.setState(
    toHome ? { settled: true } : { settled: true, captureUri: null, typingRequested: false }
  );

/**
 * Where the splash is sending this launch decides when it settles. `/lock`
 * leaves it unsettled: the PIN screen settles it itself, entering or leaving.
 */
export const settleLaunchFor = (initialRoute: unknown) => {
  if (initialRoute === '/lock') return;
  settleLaunch({ toHome: initialRoute === '/(tabs)' });
};

/** Forget anything held: the person it was meant for has signed out. */
export const dropLaunchHandoff = () =>
  useLaunchHandoff.setState({ captureUri: null, typingRequested: false });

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

/** Whether the launch is over: past the splash, and past the PIN screen if there is one. */
export const isLaunchSettled = () => useLaunchHandoff.getState().settled;

const readQueryValue = (query: string, key: string): string | null => {
  for (const pair of query.split('&')) {
    const [name, ...rest] = pair.split('=');
    if (name !== key) continue;
    const raw = rest.join('=');
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
};

/** Home, with or without the widget's query: `/`, `/?compose=type`, `?captureFile=…`. */
const HOME_LINK = /^\/?(?:\?([^#]*))?(?:#.*)?$/;

/** Whether an in-app path opens Home. Reads nothing into the store. */
export const isHomeLink = (path: string): boolean => HOME_LINK.test(path);

/**
 * A widget link (`/?captureFile=…`, `/?compose=type`) that arrived while the
 * launch is unsettled, taken straight into the store instead of being routed.
 * Routing it would open Home over the PIN screen. Returns whether `path` (an
 * in-app path) was Home's: such a link has nowhere else to go, so it is never
 * held as a destination either.
 */
export const takeWidgetLink = (path: string): boolean => {
  const match = path.match(HOME_LINK);
  if (!match) return false;
  const query = match[1] ?? '';
  const captureFile = readQueryValue(query, 'captureFile');
  if (captureFile) handOverCapture(captureFile);
  if (readQueryValue(query, 'compose') === 'type') requestTyping();
  return true;
};

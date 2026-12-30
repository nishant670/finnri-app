import type { Href } from 'expo-router';

import { relockIfDue } from '@/lib/app-relock';
import { isLaunchSettled, takeWidgetLink } from '@/lib/launch-handoff';
import { holdDestination, holdLaunchLink } from '@/lib/push-tap';

/**
 * What to do with a deep link before the router sees it.
 *
 * Google's Android OAuth clients only accept a redirect whose scheme is the
 * package name, so signing in comes back into the app as
 * `com.finnri.app:/oauth2redirect?code=…`. That scheme is registered for the
 * app, so Android hands the URL to the one activity — and *both* listeners get
 * it: `expo-auth-session`, which is waiting for exactly this and completes the
 * sign-in, and expo-router's linking, which has no `/oauth2redirect` route and
 * therefore showed its "Unmatched Route" screen. The user saw that page flash
 * between picking their Google account and landing on Home.
 *
 * Returning a falsy value tells expo-router not to navigate at all, which is
 * the right answer: the redirect is a message to the auth session, not a
 * destination. `expo-auth-session` still receives it — this only filters what
 * the router does with it.
 *
 * A friend's-EMI link names one month as `…/dues/<id>`. That month has no
 * screen of its own: it opens the EMI's screen with the month picked out, so
 * the tail is turned into a `due` parameter here.
 *
 * A link that arrives while the launch is unsettled (under the splash, or on
 * the PIN screen before it is passed) is never routed: routing it pushed its
 * screen over the PIN screen, so a widget tap opened Home without unlocking.
 * The widget's own links go into the hand-off store (`lib/launch-handoff`),
 * which the Home opened by unlocking reads exactly once; anything else is held
 * like a push tap (`lib/push-tap`) and opened once the PIN screen is passed.
 * Leaving the PIN screen any other way (Switch account) drops both.
 *
 * The link that starts the app (`initial`) is held the same way when it is one
 * of the links people are sent (`HELD_LAUNCH_LINKS`). Routing it mounted its
 * screen under the splash, and the launch's `router.replace` to Home or the PIN
 * screen then threw it away: a group invite tapped with the app closed opened
 * Home and nothing else, and only a second tap, with the app running, reached
 * the invite. Home mounts instead, and the held link opens once the splash (and
 * any PIN screen) is passed. Widget links are Home's and Home takes them
 * (`lib/launch-handoff`). Any other link that starts the app opens Home too: the
 * launch replaced those screens anyway, except an address that doesn't exist,
 * whose "Unmatched Route" page stayed on top of the PIN screen. A launch Android replays from Recents or after
 * killing the process carries no link at all
 * (`plugins/withStaleLaunchLinkGuard.js`).
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  let target = path;
  try {
    if (path.includes('oauth2redirect')) {
      return null;
    }
    const emiMonth = path.match(
      /^(.*\/(?:split\/emi-requests|emi-plans)\/\d+)\/dues\/(\d+)\/?(?:[?#].*)?$/
    );
    if (emiMonth) {
      target = `${emiMonth[1]}?due=${emiMonth[2]}`;
    }
  } catch {
    // A malformed URL is not worth crashing a cold start over; let the router
    // deal with it as it did before.
  }
  if (initial) {
    // Written every time, null included, so a link from an earlier launch that
    // never finished cannot open in this one.
    const inApp = inAppPath(target);
    const held = isHeldLaunchLink(inApp);
    holdLaunchLink(held ? (inApp as Href) : null);
    return /^\/(?:[?#]|$)/.test(inApp) ? target : '/';
  }
  // Away long enough for the app lock to come back (SEC-9): the link waits
  // behind it like any other that arrives while the PIN is up.
  relockIfDue();
  if (!isLaunchSettled()) {
    const inApp = inAppPath(target);
    if (!takeWidgetLink(inApp)) holdDestination(inApp as Href);
    return null;
  }
  return target;
}

/**
 * The in-app path of a link: `finnri://invite/split/x`, an App Link
 * `https://finnri.app/invite/split/x` and `/invite/split/x` are all
 * `/invite/split/x`; the widget's `com.finnri.app://?compose=type` is
 * `/?compose=type`. A custom scheme's "host" is the path's first segment.
 */
export function inAppPath(url: string): string {
  if (url.startsWith('/')) return url;
  const web = url.match(/^https?:\/\/[^/?#]*(.*)$/i);
  const rest = web ? web[1] : (url.match(/^[a-z][a-z0-9+.-]*:\/\/(.*)$/i)?.[1] ?? url);
  return rest.startsWith('/') ? rest : `/${rest}`;
}

/**
 * The links people are sent, which are worth opening over the launch's own
 * route, and the inbox a shared bank text opens (`lib/shared-text`).
 */
const HELD_LAUNCH_LINKS = [
  /^\/invite\/split\/[^/?#]+/,
  /^\/emi-plans\/\d+/,
  /^\/split\/emi-requests\/\d+/,
  /^\/split\/emi-adjustments\/\d+/,
  // "Share → Finnri" (`FinnriShareActivity`): the text waits on the phone, not in the link.
  /^\/sms-inbox(?:[?#]|$)/,
];

export const isHeldLaunchLink = (path: string): boolean =>
  HELD_LAUNCH_LINKS.some((pattern) => pattern.test(path));

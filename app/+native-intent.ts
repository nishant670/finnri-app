import type { Href } from 'expo-router';

import { isHomeLink, isLaunchSettled, takeWidgetLink } from '@/lib/launch-handoff';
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
 * The link that starts the app (`initial`) is held the same way unless it is
 * Home's. Routing it mounted its screen under the splash, and the launch's
 * `router.replace` to Home or the PIN screen then threw it away: a group invite
 * tapped with the app closed opened Home and nothing else, and only a second
 * tap, with the app running, reached the invite. Home mounts instead, and the
 * held link opens once the splash (and any PIN screen) is passed. A widget link
 * is Home's, so it is routed as before and Home takes it (`lib/launch-handoff`).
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
    const inApp = inAppPath(target);
    if (isHomeLink(inApp)) return target;
    holdLaunchLink(inApp as Href);
    return '/';
  }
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

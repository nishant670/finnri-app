import type { Href } from 'expo-router';

import { notificationDestination } from './notification-kinds';
import { SHARED_TEXT_PATH, dropSharedText } from './shared-text';
import { fetchNotifications, markNotificationRead, type AppNotification } from './notifications';

/**
 * Where tapping a push goes: the same screen as tapping that notification in
 * the app's list, or the list when it has no screen of its own.
 */
export const pushTapDestination = (data: unknown): Href => {
  const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return (
    notificationDestination({
      type: typeof payload.type === 'string' ? payload.type : '',
      action_url: typeof payload.action_url === 'string' ? payload.action_url : undefined,
    }) ?? '/notifications'
  );
};

type OpenDestination = (destination: Href) => void;

let appIsOpen = false;
let heldDestination: Href | null = null;
/**
 * The link that started the app, kept apart from `heldDestination` because it
 * can arrive before the root layout's `markAppLaunching`, which would
 * otherwise clear it. It belongs to this launch, so the reset has no reason to.
 */
let launchLink: Href | null = null;
let lastHandledTap: string | null = null;

/**
 * Whether this tap is new. The same tap can arrive twice on a cold start, as a
 * listener event and as the "last response" read at launch.
 */
export const isNewPushTap = (notificationId: string | undefined): boolean => {
  if (!notificationId) return true;
  if (notificationId === lastHandledTap) return false;
  lastHandledTap = notificationId;
  return true;
};

/**
 * Opens a tapped push, or waits if the app hasn't finished launching. A tap
 * that starts the app arrives under the splash, and navigating then would be
 * overwritten by the launch route, or worse, skip the PIN screen.
 */
export const openPushDestination = (destination: Href, open: OpenDestination) => {
  if (appIsOpen) {
    open(destination);
    return;
  }
  heldDestination = destination;
};

/**
 * Holds a destination until `markAppOpen`, whatever state the app is in. For a
 * link that arrived while the PIN screen was up (`app/+native-intent.ts`).
 */
export const holdDestination = (destination: Href) => {
  heldDestination = destination;
};

/**
 * Holds the link that started the app (`app/+native-intent.ts`) until
 * `markAppOpen`, so it opens over the launch's own route instead of under it.
 */
export const holdLaunchLink = (destination: Href | null) => {
  launchLink = destination;
};

/** A split-group invite: the one link worth opening for somebody not signed in. */
export const isSplitInviteLink = (destination: Href): boolean =>
  typeof destination === 'string' && /^\/invite\/split\/[^/?#]+/.test(destination);

/**
 * What the splash does with a link held for after it (`app/_layout.tsx`).
 * Signed in, it opens. Signed out, only an invite does, replacing Welcome or
 * sign-in: the invite sends them through sign-in and on into the group, and
 * Back from there must not land on a sign-in screen. Any other screen would
 * fail without an account. A bank text shared while signed out is dropped
 * with its link, so it can never land in whoever signs in next.
 */
export const openAfterLaunch =
  ({
    signedIn,
    push,
    replace,
  }: {
    signedIn: boolean;
    push: OpenDestination;
    replace: OpenDestination;
  }): OpenDestination =>
  (destination) => {
    if (signedIn) push(destination);
    else if (isSplitInviteLink(destination)) replace(destination);
    else if (destination === SHARED_TEXT_PATH) dropSharedText();
  };

/**
 * The root layout mounted: a splash, and possibly the PIN screen, are on their
 * way. A fresh MainActivity in a live process remounts the root with this
 * module still saying "open" from the last launch, and a tap on the PIN screen
 * then pushed its screen straight over it.
 */
export const markAppLaunching = () => {
  appIsOpen = false;
  heldDestination = null;
};

/**
 * Call once the person is past the splash and any PIN screen. Without `open`,
 * a held tap is dropped.
 */
export const markAppOpen = (open?: OpenDestination) => {
  appIsOpen = true;
  const destination = heldDestination ?? launchLink;
  heldDestination = null;
  launchLink = null;
  if (destination) open?.(destination);
};

/**
 * Pushes whose tap counts as reading the notification. Friend's EMI tells the
 * plan's owner whether a reminder was seen, and tapping the push is seeing it.
 */
const READ_ON_TAP_PREFIX = 'split.emi.';

type ReadOnTapDeps = {
  fetchUnread: (token: string) => Promise<{ notifications: AppNotification[] }>;
  markRead: (token: string, id: number) => Promise<unknown>;
};

const defaultReadOnTapDeps: ReadOnTapDeps = {
  fetchUnread: (token) => fetchNotifications(token, 'unread'),
  markRead: markNotificationRead,
};

/**
 * Marks the tapped push's notification read.
 *
 * A push names its own row (`notification_id`), which is marked first and does
 * not wait on the list. Every reminder for one month of an EMI shares a link,
 * and a tap on any of them has seen that month's ask, so the other unread rows
 * with the same type and link are marked too. A push sent before the id was
 * added has only those. Returns how many were marked.
 */
export const markPushTapRead = async (
  token: string | null | undefined,
  data: unknown,
  deps: ReadOnTapDeps = defaultReadOnTapDeps
): Promise<number> => {
  const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const type = typeof payload.type === 'string' ? payload.type : '';
  const actionURL = typeof payload.action_url === 'string' ? payload.action_url : '';
  if (!token || !actionURL || !type.startsWith(READ_ON_TAP_PREFIX)) return 0;

  const ownId = Number(payload.notification_id);
  const hasOwnId = Number.isInteger(ownId) && ownId > 0;
  if (hasOwnId) await deps.markRead(token, ownId);

  const { notifications } = await deps.fetchUnread(token);
  const others = notifications.filter(
    (notification) =>
      notification.type === type &&
      notification.action_url === actionURL &&
      !(hasOwnId && notification.id === ownId)
  );
  await Promise.all(others.map((notification) => deps.markRead(token, notification.id)));
  return others.length + (hasOwnId ? 1 : 0);
};

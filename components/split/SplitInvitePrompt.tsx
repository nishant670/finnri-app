import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { ThemedConfirmDialog } from '@/components/ui/ThemedConfirmDialog';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useOnAppUnlocked } from '@/hooks/use-relock-gate';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { isAppRelocked, relockIfDue } from '@/lib/app-relock';
import { claimSessionPopup, isSessionPopupClaimed } from '@/lib/session-popups';
import { deferredSplitInvites, deferSplitInvite } from '@/lib/split-invite-deferrals';
import { joinedGroupRoute } from '@/lib/split-joined-group';
import {
  acceptSplitGroupInvite,
  fetchPendingSplitGroupInvites,
  type PendingSplitGroupInvite,
} from '@/lib/splits';

/**
 * The invite, brought to the user instead of left in a screen they may never
 * open.
 *
 * Being added to a group is somebody else's decision about you, so it is put in
 * front of you on open with both answers available: accept, and you are in the
 * group; check later, and it waits unread in notifications exactly as it was.
 * Neither answer is the quiet one — closing the dialog is a deferral, not a
 * refusal, and nothing is marked read until it is actually acted on.
 *
 * Each invite asks once, one a session (`lib/session-popups`). The rest wait
 * behind the bell.
 */
export function SplitInvitePrompt() {
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const dialog = useAppDialog();
  const [current, setCurrent] = useState<PendingSplitGroupInvite | null>(null);
  const [accepting, setAccepting] = useState(false);
  const loadingRef = useRef(false);

  const loadPendingInvites = useCallback(async () => {
    // Not while the re-lock is up: "Join <group>?" is somebody's name and a
    // button that acts without the PIN. `relockIfDue` because this runs on the
    // same return to the app that raises the lock, possibly before the lock's
    // own listener has. It asks again once the PIN is in (below).
    if (!token || loadingRef.current || relockIfDue() || isSessionPopupClaimed()) return;
    loadingRef.current = true;
    try {
      const [pending, deferred] = await Promise.all([
        fetchPendingSplitGroupInvites(token),
        deferredSplitInvites(),
      ]);
      const next = pending.find((invite) => !deferred.has(invite.id));
      if (next && !isAppRelocked() && claimSessionPopup('invite')) setCurrent(next);
    } finally {
      loadingRef.current = false;
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      setCurrent(null);
      return;
    }
    void loadPendingInvites();
  }, [loadPendingInvites, token]);

  // Coming back from the background is opening the app too. Anything already
  // deferred stays deferred, so this can only surface something new.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (status === 'active') void loadPendingInvites();
    });
    return () => subscription.remove();
  }, [loadPendingInvites]);

  useOnAppUnlocked(() => void loadPendingInvites());

  const deferInvite = () => {
    if (!current) return;
    void deferSplitInvite(current.id);
    setCurrent(null);
  };

  const acceptInvite = async () => {
    if (!token || !current || accepting) return;
    setAccepting(true);
    try {
      const joined = await acceptSplitGroupInvite(token, current.token);
      setCurrent(null);
      // Land in the group itself, so "you have joined" is something the user
      // sees rather than something they are told.
      router.push(joinedGroupRoute(joined?.group?.id ?? current.group_id));
    } catch (acceptError) {
      // The dialog owns the screen, so the failure has to replace it rather
      // than sit behind it. Deferring keeps the invite in notifications, where
      // the full invite screen can explain a paywall or a revoked link.
      deferInvite();
      void dialog.alert({
        title: `Could not join ${current.group_name}`,
        message: getFriendlyErrorMessage(acceptError, 'Unable to join this split group right now.'),
        tone: 'error',
      });
    } finally {
      setAccepting(false);
    }
  };

  if (!current) return null;

  return (
    <ThemedConfirmDialog
      visible
      title={`Join ${current.group_name}?`}
      message={`${current.owner_name} added you to ${current.group_name} on Finnri. Accept to see the group and everything already split in it.`}
      iconName="account-group-outline"
      confirmLabel="Accept"
      cancelLabel="Check later"
      loading={accepting}
      onCancel={deferInvite}
      onConfirm={() => void acceptInvite()}
    />
  );
}

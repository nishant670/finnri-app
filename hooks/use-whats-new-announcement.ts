import { useCallback, useRef, useState } from 'react';

import { isAppRelocked, relockIfDue } from '@/lib/app-relock';
import {
  currentBuild,
  isNotesDotSeen,
  markNotesSeen,
  readUnseenNotes,
  useAppUpdateStore,
} from '@/lib/app-update';
import { claimSessionPopup } from '@/lib/session-popups';
import type { WhatsNewRelease } from '@/lib/whats-new/releases';

/**
 * Finds the notes for an update the person hasn't seen yet. Most releases only
 * light the bell (`notesWaiting`) and wait in Notifications
 * (`WhatsNewRow`); one marked `big` is held for the after-update sheet. Once
 * per update: closing the sheet, either way, records this build as seen.
 *
 * Home mounts under the splash on every cold start, whoever the user turns out
 * to be, so nothing is shown until the splash has gone. By then a locked or
 * signed-out launch has already replaced Home, and this check does not run.
 */
export function useWhatsNewAnnouncement({ canInterrupt }: { canInterrupt: () => boolean }) {
  const [release, setRelease] = useState<WhatsNewRelease | null>(null);
  const [notesWaiting, setNotesWaiting] = useState(false);
  const shownRef = useRef(false);

  const check = useCallback(async () => {
    // Never while the re-lock is up; Home checks again on unlock.
    if (!useAppUpdateStore.getState().entered || relockIfDue()) return;
    const build = currentBuild();
    const [unseen, dotSeen] = await Promise.all([readUnseenNotes(build), isNotesDotSeen(build)]);
    // Asked on every return to Home: the notes may have been read since.
    setNotesWaiting(unseen.length > 0 && !dotSeen);
    // Someone who skipped versions still gets the big one they missed.
    const big = unseen.find((candidate) => candidate.big);
    if (!big || shownRef.current || isAppRelocked() || !canInterrupt()) return;
    // Taken by something else: the dot stands in until next session.
    if (!claimSessionPopup('whats_new')) return;
    shownRef.current = true;
    setRelease(big);
  }, [canInterrupt]);

  const close = useCallback(() => {
    setRelease(null);
    setNotesWaiting(false);
    void markNotesSeen(currentBuild());
  }, []);

  return { release, notesWaiting, check, close };
}

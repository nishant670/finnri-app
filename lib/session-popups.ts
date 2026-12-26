import { AppState } from 'react-native';

/**
 * One unprompted pop-up per session (cleaner screens, rule 5; confirmed by the
 * owner 23 Dec 2026).
 *
 * What's new, the plans sheet, a gift and a group invite each decide for
 * themselves when they are due. This is the one thing they share: the first to
 * claim the session shows, and the rest wait. Nothing is lost by waiting: the
 * invite and the gift are unread behind the bell, the notes put a dot on it,
 * and each asks again next session.
 *
 * What answers something the person just did does not ask here and is never
 * held back: a duplicate, a budget that is spent, the plans sheet when credits
 * run out.
 *
 * A session is a launch, or a return after an hour away (as long as the app
 * lock allows): Android keeps the process alive for days.
 */
const NEW_SESSION_AFTER_MS = 60 * 60 * 1000;

export type SessionPopup = 'whats_new' | 'plans' | 'gift' | 'invite' | 'rating';

let claimed: SessionPopup | null = null;
let questioned = false;
let troubled = false;
let leftAt: number | null = null;

/** Takes the session's one pop-up. False when it is already gone. */
export const claimSessionPopup = (popup: SessionPopup): boolean => {
  if (claimed) return false;
  claimed = popup;
  return true;
};

export const isSessionPopupClaimed = () => claimed !== null;

/**
 * A question about a save took the screen (budget exceeded, a bill's printed
 * balance, a payment rule). It uses up nobody's turn, but nothing is sold in
 * the same session.
 */
export const noteSessionQuestion = () => {
  questioned = true;
};

/** Something failed in front of the person: no asking for a rating today. */
export const noteSessionTrouble = () => {
  troubled = true;
};

export const hadSessionTrouble = () => troubled;

/** Whether anything at all has interrupted this session: the plans sheet's test. */
export const hasSessionInterruption = () => claimed !== null || questioned;

/** A new session: after sign-out, and after long enough away. */
export const resetSessionPopups = () => {
  claimed = null;
  questioned = false;
  troubled = false;
};

/** Registered on import, so it runs before any screen's own return-to-app check. */
AppState.addEventListener('change', (state) => {
  if (state === 'background') {
    leftAt = Date.now();
  } else if (state === 'active') {
    if (leftAt !== null && Date.now() - leftAt >= NEW_SESSION_AFTER_MS) resetSessionPopups();
    leftAt = null;
  }
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import { isAppRelocked } from './app-relock';
import { claimSessionPopup, hadSessionTrouble, hasSessionInterruption } from './session-popups';

/**
 * Asks Google Play to show its own rating card after something went well
 * (PRD-5). iOS shows Apple's.
 *
 * Play decides whether the card appears and never says whether it did, so this
 * is only ever a quiet request: no button leads here, nothing on screen
 * mentions it, and nothing is asked first. Play's rules forbid "Do you like
 * Finnri?" before the card, and rewards for a rating.
 *
 * It is rare on purpose: after a week of having the app, never in a session
 * where anything failed or anything else popped up, once in four months, and
 * three times in all.
 */
const MEMORY_KEY = 'finnri.rating-prompt.v1';
const DAY_MS = 24 * 60 * 60 * 1000;
export const RATING_MIN_AGE_MS = 7 * DAY_MS;
export const RATING_COOL_DOWN_MS = 120 * DAY_MS;
export const RATING_MAX_ASKS = 3;
/** Long enough to see that the settlement saved, or the figure, first. */
const SETTLE_MS = 1800;

export type RatingMemory = {
  /** When this phone first ran a build that can ask. */
  since: number;
  asks: number[];
};

const readMemory = async (): Promise<RatingMemory | null> => {
  const raw = await AsyncStorage.getItem(MEMORY_KEY);
  if (!raw) return null;
  try {
    const { since, asks } = JSON.parse(raw) as Partial<RatingMemory>;
    if (typeof since === 'number' && Array.isArray(asks)) return { since, asks };
  } catch {
    // Unreadable: start again from today, which errs towards not asking.
  }
  return null;
};

const writeMemory = (memory: RatingMemory) => AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(memory));

export const canAskForRating = ({ since, asks }: RatingMemory, now: number) =>
  now - since >= RATING_MIN_AGE_MS &&
  asks.length < RATING_MAX_ASKS &&
  asks.every((at) => now - at >= RATING_COOL_DOWN_MS);

/** Starts the week's wait. Called at launch; does nothing after the first time. */
export const noteRatingEligibleSince = async (now = Date.now()) => {
  try {
    if (!(await readMemory())) await writeMemory({ since: now, asks: [] });
  } catch {
    // No memory, no asking.
  }
};

const isQuiet = () => !hasSessionInterruption() && !hadSessionTrouble() && !isAppRelocked();

const ask = async (isCancelled: () => boolean) => {
  try {
    const memory = await readMemory();
    const now = Date.now();
    if (!memory || !canAskForRating(memory, now)) return;
    // Loaded here because importing a native module the build lacks throws.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StoreReview = require('expo-store-review') as typeof import('expo-store-review');
    if (!(await StoreReview.isAvailableAsync())) return;
    // Last, and together: whatever happened while waiting has the screen now.
    if (isCancelled() || !isQuiet() || !claimSessionPopup('rating')) return;
    // Saved before asking, so a crash in between can't make this ask every day.
    await writeMemory({ ...memory, asks: [...memory.asks, now] });
    await StoreReview.requestReview();
  } catch {
    // A rating is never worth an error message.
  }
};

/**
 * Something just went well. Returns a cancel, for when the person moves on
 * before the moment has settled.
 */
export const considerRatingPrompt = () => {
  let cancelled = false;
  const timer = setTimeout(() => void ask(() => cancelled), SETTLE_MS);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
};

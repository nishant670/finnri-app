/** PRD-5: Play's own rating card, rarely, after something went well. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

import { getFriendlyErrorMessage } from '@/lib/api-error';
import { unlockApp, useAppRelock } from '@/lib/app-relock';
import type { DashboardSummary } from '@/lib/insights';
import { isKeptWeek } from '@/lib/kept';
import {
  canAskForRating,
  considerRatingPrompt,
  noteRatingEligibleSince,
  RATING_COOL_DOWN_MS,
  RATING_MIN_AGE_MS,
} from '@/lib/rating-prompt';
import {
  claimSessionPopup,
  isSessionPopupClaimed,
  noteSessionQuestion,
  noteSessionTrouble,
  resetSessionPopups,
} from '@/lib/session-popups';

jest.mock('expo-store-review', () => ({
  isAvailableAsync: jest.fn(async () => true),
  requestReview: jest.fn(async () => undefined),
}));

const NOW = new Date('2026-12-23T12:00:00+05:30').getTime();
const KEY = 'finnri.rating-prompt.v1';
const remember = (since: number, asks: number[] = []) =>
  AsyncStorage.setItem(KEY, JSON.stringify({ since, asks }));
const settle = () => jest.advanceTimersByTimeAsync(5000);
const requestReview = StoreReview.requestReview as jest.Mock;

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  requestReview.mockReset().mockResolvedValue(undefined);
  (StoreReview.isAvailableAsync as jest.Mock).mockReset().mockResolvedValue(true);
  await AsyncStorage.clear();
  resetSessionPopups();
  unlockApp();
});
afterEach(() => jest.useRealTimers());

describe('how rarely', () => {
  it('waits a week, then four months between asks, and stops at three', () => {
    expect(canAskForRating({ since: NOW - RATING_MIN_AGE_MS + 1, asks: [] }, NOW)).toBe(false);
    expect(canAskForRating({ since: NOW - RATING_MIN_AGE_MS, asks: [] }, NOW)).toBe(true);
    expect(canAskForRating({ since: 0, asks: [NOW - RATING_COOL_DOWN_MS + 1] }, NOW)).toBe(false);
    expect(canAskForRating({ since: 0, asks: [NOW - RATING_COOL_DOWN_MS] }, NOW)).toBe(true);
    expect(canAskForRating({ since: 0, asks: [1, 2, 3] }, NOW)).toBe(false);
  });

  it('starts the week once, not at every launch', async () => {
    await noteRatingEligibleSince(1000);
    await noteRatingEligibleSince(2000);
    expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual({ since: 1000, asks: [] });
  });

  it('does not ask a phone it has no memory of', async () => {
    considerRatingPrompt();
    await settle();
    expect(requestReview).not.toHaveBeenCalled();
  });
});

describe('a good moment', () => {
  beforeEach(() => remember(NOW - RATING_MIN_AGE_MS));

  it('asks once, remembers it and takes the session’s one pop-up', async () => {
    considerRatingPrompt();
    expect(requestReview).not.toHaveBeenCalled();
    await settle();
    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(isSessionPopupClaimed()).toBe(true);
    expect(JSON.parse((await AsyncStorage.getItem(KEY))!).asks).toHaveLength(1);

    resetSessionPopups();
    considerRatingPrompt();
    await settle();
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another pop-up', () => void claimSessionPopup('gift')],
    ['a question about a save', noteSessionQuestion],
    ['a failure', noteSessionTrouble],
    ['an error put into words', () => void getFriendlyErrorMessage(new Error('x'))],
    ['the PIN screen', () => useAppRelock.setState({ locked: true })],
  ])('stays quiet after %s, even one that came while waiting', async (_, happen) => {
    considerRatingPrompt();
    happen();
    await settle();
    expect(requestReview).not.toHaveBeenCalled();
    expect(JSON.parse((await AsyncStorage.getItem(KEY))!).asks).toEqual([]);
  });

  it('is called off when they move on', async () => {
    considerRatingPrompt()();
    await settle();
    expect(requestReview).not.toHaveBeenCalled();
    expect(isSessionPopupClaimed()).toBe(false);
  });

  it('leaves the session alone where the store has no card', async () => {
    (StoreReview.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    considerRatingPrompt();
    await settle();
    expect(isSessionPopupClaimed()).toBe(false);
  });

  it('says nothing when the store fails', async () => {
    requestReview.mockRejectedValue(new Error('no Play'));
    considerRatingPrompt();
    await expect(settle()).resolves.not.toThrow();
  });
});

describe('a kept week', () => {
  const summary = (total_income: number, total_spent: number) =>
    ({ total_income, total_earned: total_income, total_spent }) as DashboardSummary;
  it('needs income, money kept and a week of the month', () => {
    expect(isKeptWeek(summary(50000, 20000), new Date(2026, 11, 8))).toBe(true);
    expect(isKeptWeek(summary(50000, 20000), new Date(2026, 11, 7))).toBe(false);
    expect(isKeptWeek(summary(50000, 60000), new Date(2026, 11, 20))).toBe(false);
    expect(isKeptWeek(summary(0, 0), new Date(2026, 11, 20))).toBe(false);
  });
});

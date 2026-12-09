import { readApiError } from './api-error';
import { getClientTimeZone } from './datetime';
import { API_BASE_URL } from './transactions';

/**
 * The first-week ritual (B3, ../docs/first-week/PLAN_2026-12-09.md): day 1
 * "log 3", day 3 "your first leak", day 7 "your first week". The server
 * decides the day and the step; the app shows it.
 */

export type FirstWeekLeak = {
  kind: 'owed' | 'subscription' | 'category';
  /** "Food is 31% of your spending", "Rahul owes you ₹1,500". */
  text: string;
  amount: number;
  percentage?: number;
  category?: string;
};

export type FirstWeekRecap = {
  entries: number;
  spent: number;
  /** Null with no earned income logged: no "kept" figure built on missing income. */
  kept: number | null;
  leak: FirstWeekLeak | null;
  top_category?: string;
};

export type FirstWeekStep = 'day1' | 'day3' | 'day7' | '';

export type FirstWeek = {
  active: boolean;
  day: number;
  step: FirstWeekStep;
  entries: number;
  target: number;
  leak: FirstWeekLeak | null;
  recap: FirstWeekRecap | null;
  off: boolean;
};

const headers = (token: string, json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  Authorization: `Bearer ${token}`,
});

export const fetchFirstWeek = async (token: string): Promise<FirstWeek> => {
  const params = new URLSearchParams({ tz: getClientTimeZone() });
  const response = await fetch(`${API_BASE_URL}/v1/first-week?${params.toString()}`, {
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not load your first week.');
  }
  return response.json();
};

/** The Profile switch: true turns the cards and pushes off. */
export const setFirstWeekOff = async (token: string, off: boolean): Promise<boolean> => {
  const response = await fetch(`${API_BASE_URL}/v1/user/first-week`, {
    method: 'PUT',
    headers: headers(token, true),
    body: JSON.stringify({ off }),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not save this setting.');
  }
  return ((await response.json()) as { off: boolean }).off;
};

/**
 * What the Home card says for the current step, or null for no card. With
 * stealth mode on ("Hide amounts on Home") it carries no figures or names.
 */
export const firstWeekCard = (
  week: FirstWeek | null,
  hideAmounts = false
): { title: string; body: string } | null => {
  if (!week?.active) return null;
  if (week.step === 'day3') {
    if (!week.leak) {
      // Logged enough but nothing stands out yet: no card, rather than asking
      // for entries they already made.
      if (week.entries >= week.target) return null;
      return {
        title: 'Your first leak is almost ready',
        body: 'Log 3 things you spent to see where your money goes.',
      };
    }
    return {
      title: 'Your first leak',
      body: hideAmounts
        ? 'Based on what you logged. Tap to see it.'
        : `Based on what you logged: ${week.leak.text}.`,
    };
  }
  if (week.step === 'day7') {
    return {
      title: 'Your first week with Finnri',
      body: 'What you logged, spent and kept, and your first leak.',
    };
  }
  return null;
};

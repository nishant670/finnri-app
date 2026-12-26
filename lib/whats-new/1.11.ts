import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.11, planned as versionCode 23: the cleaner screens (#254 to #259).
 * `big`, because five screens change at once; things moved rather than went,
 * so each card says where. Add whatever else joins 1.11 before the build.
 */
export const release1_11: WhatsNewRelease = {
  versionCode: 23,
  versionName: '1.11',
  month: '2026-12',
  headline: 'Calmer screens: less to scroll past, fewer pop-ups, and everything still one tap away.',
  big: true,
  items: [
    {
      kind: 'ui',
      title: 'Insights, in one short list',
      body: 'Budgets, entries to fix and payments that look recurring are now one list, What stands out. The full breakdown is under Details.',
      compare: 'insights',
    },
    {
      kind: 'ui',
      title: 'Fewer pop-ups',
      body: 'Most things now wait behind the bell. Going over a budget still stops you; getting close is a line at the bottom.',
      compare: 'popups',
    },
    {
      kind: 'improved',
      title: 'Card and account pages are shorter',
      body: 'Your bill and your month come first. The annual fee, EMIs, transfers and the rest are one line each under Details. Edit account is in the ⋯ menu.',
    },
    {
      kind: 'improved',
      title: 'Money is easier to scan',
      body: 'Budgets show the three that matter most, and calculators and Plan a purchase share one Tools button. Events is in the Transactions ⋯ menu.',
    },
    {
      kind: 'improved',
      title: 'Splits: payments to confirm, together',
      body: 'They sit in one card at the top, and each person has one button: Remind or Settle up. When a friend pays your card EMI and you close it early, you choose: they keep paying monthly, or pay the rest now. Invite links now work for 3 days; share again for a new one.',
    },
    {
      kind: 'improved',
      title: 'AI credits in one place',
      body: 'What uses AI credits and your AI usage are both in Plans & credits.',
    },
  ],
};

import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.10: everything on testing after Play build 21 (1.9), staged as
 * versionCode 22. Friendly split reminders (#249, API finnri-api#186, web
 * finnri-web#81), the cleaner Home (#248, shown as a before/after pair, C13),
 * saves that keep failing set aside (#242), the PIN pad for TalkBack and
 * easier-to-read words and bigger touch areas (#240, #247), typed member names
 * (API finnri-api#182) and transfers in the CSV export (API finnri-api#183).
 * The guest trial cap (finnri-api#184, web #80), the Friend's EMI group on add
 * screens (#245), the One total warning (#247) and the Kept and bank-text events
 * (#246) change nothing people need to read about.
 */
export const release1_10: WhatsNewRelease = {
  versionCode: 22,
  versionName: '1.10',
  month: '2026-12',
  headline: 'Friendly reminders for money friends owe you, a calmer Home, and saves that never hold up the rest.',
  items: [
    {
      kind: 'new',
      title: 'Friendly reminders, sent for you',
      body: 'While ₹100 or more is open, Finnri sends a friend on Finnri a gentle, no-rush reminder after 7, 14 and 28 days, then stops. For friends not on Finnri, it reminds you to send one. Turn it off for anyone from their page in Splits.',
      link: '/split',
    },
    {
      kind: 'ui',
      title: 'Less on top of Home',
      body: 'Your month, goal and friends still sit on top, in less space. Things that need you wait in one line, and the rest is behind the bell.',
      compare: 'home',
    },
    {
      kind: 'improved',
      title: 'A save that keeps failing steps aside',
      body: 'If one save keeps failing on our side, Finnri sets it aside with Try again and Discard, so the rest still go through.',
    },
    {
      kind: 'improved',
      title: 'Easier to read and tap',
      body: 'TalkBack reads the PIN pad, coloured words are easier to read, and small buttons are easier to hit.',
    },
    {
      kind: 'fix',
      title: 'Group member names',
      problem: 'A name you typed for a group member could show with a number added, like “Rahul 7”.',
      fix: 'Names show exactly as you typed them.',
    },
    {
      kind: 'fix',
      title: 'Your CSV export adds up',
      problem: 'Money moved between your own accounts was missing from the export, so it didn’t match your balances.',
      fix: 'Transfers are in the export, so it adds up to your balances.',
    },
  ],
};

import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.12, planned as versionCode 24: EMIs between friends both ways, and
 * the bank's EMI letter. Add whatever else joins 1.12 before the build.
 */
export const release1_12: WhatsNewRelease = {
  versionCode: 24,
  versionName: '1.12',
  month: '2027-01',
  headline: 'Add an EMI from your bank’s letter, and settle EMIs with a friend both ways.',
  items: [
    {
      kind: 'new',
      title: 'Your bank’s EMI letter does the typing',
      body: 'On a card, tap Add an EMI and choose the PDF or screenshots your bank sent. Finnri fills in the amount, months and dates, asks if you or a friend pays it, and keeps the letter with the EMI.',
    },
    {
      kind: 'new',
      title: 'EMIs on each other’s cards',
      body: 'A friend pays an EMI on your card and you pay one on theirs? Once you both agree, Finnri sets one against the other each month and reminds only for the difference.',
    },
  ],
};

import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.5: what lands on testing after Play build 16 (1.4), staged as
 * versionCode 17. Starts with Friend's EMI (the API half is finnri-api#141);
 * add to this file as more lands before the build.
 */
export const release1_5: WhatsNewRelease = {
  versionCode: 17,
  versionName: '1.5',
  month: '2026-12',
  headline: 'A friend bought something on your card as an EMI? Finnri now reminds them each month, so you don’t have to.',
  items: [
    {
      kind: 'new',
      title: 'A friend’s EMI on your card',
      body: 'On a card’s EMI plan, choose Someone else under Who pays this EMI? and pick your friend. Each month becomes money they owe you and stays out of your spending. Once they accept, Finnri reminds them before it’s due. It’s free.',
      link: '/cards',
    },
    {
      kind: 'new',
      title: 'See if the reminder was seen',
      body: 'Each month on the plan shows Seen or Not seen yet. If it wasn’t seen, Nudge on WhatsApp opens their chat with the message written. They tap I’ve paid, you tap Confirm, and the month is closed.',
    },
    {
      kind: 'improved',
      title: 'EMIs on the Splits tab',
      body: 'EMIs a friend pays you for, and ones you pay a friend for, are listed with the month that’s due.',
    },
  ],
};

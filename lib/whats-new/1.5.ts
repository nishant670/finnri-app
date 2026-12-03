import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.5: everything on testing after Play build 16 (1.4), staged as
 * versionCode 17. Friend's EMI (app#176/#177, API finnri-api#141), free
 * credit requests (#171), Bills & dues and Add account (#172), Profile tools,
 * recurring swipes and what's left on each EMI (#174), the calendar jump
 * (#175) and Home saves kept on the phone (#170). The tray's deleted-entry fix
 * (#169) and the test-only #168 change nothing anyone sees, so they have no card.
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
      body: 'On a card’s EMI plan, choose Someone else under Who pays this EMI? and pick your friend. Each month becomes money they owe you and stays out of your spending. Once they accept, Finnri reminds them before it’s due, and you see whether each reminder was seen. Not seen? Nudge on WhatsApp opens their chat with the message written. It’s free.',
      link: '/cards',
    },
    {
      kind: 'new',
      title: 'Ask for free AI credits',
      body: 'Can’t buy a pass right now? At the bottom of Plans & credits, tell us how many credits you need and why. You need an account to ask.',
      link: '/credit-request',
    },
    {
      kind: 'improved',
      title: 'Bills & dues, by the month',
      body: 'One figure for what’s left to pay this month, what needs you this week, and the rest folded by week. A card is due what its bill asks for, and Add account opens on every type at once.',
    },
    {
      kind: 'improved',
      title: 'Saved even when the network drops',
      body: 'If an entry from Home gets no answer, it waits on your phone and is sent when you’re back online. It counts in your totals once it’s sent.',
    },
    {
      kind: 'improved',
      title: 'Jump to any month and year',
      body: 'Tap the month at the top of any calendar to pick a year, then a month. No more tapping back one month at a time.',
    },
    {
      kind: 'improved',
      title: 'What’s left on each EMI and loan',
      body: 'Each one shows how many are paid, how many are left and how much is to go. Swipe a recurring payment right to mark it paid, and find Calculators and Export in Profile.',
    },
  ],
};

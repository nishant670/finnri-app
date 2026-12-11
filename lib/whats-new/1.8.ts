import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.8: everything on testing after Play build 19 (1.7), staged as
 * versionCode 20. Savings goals (#205, API finnri-api#155), the money check
 * and goal leaks (#208, #209, API finnri-api#157/#159), "Can I afford it?"
 * (#210, API finnri-api#160), account linking, account art, transfers and
 * investment/loan figures (#204, #216, #217, #218, API finnri-api#154/#165/
 * #166, finnri-web#74), invite cold start (#207, finnri-web#72) and
 * one-on-one splits on both sides (#221, API finnri-api#169). The spoken
 * split/date fixes (API finnri-api#156/#158) are server-side and need no card. The audit PRs (#211,
 * #212, #213 and their API halves) change nothing people need to read about.
 */
export const release1_8: WhatsNewRelease = {
  versionCode: 20,
  versionName: '1.8',
  month: '2026-12',
  headline: 'Save towards goals, see where money slips away, and check if you can afford something before you buy it.',
  items: [
    {
      kind: 'new',
      title: 'Savings goals',
      body: 'Set a goal with an amount and a month, or an amount a month. Log money you put away with the new Savings tag, or link a SIP, and the goal fills up. Only what you set aside counts. Pin one to Home.',
      link: '/money?segment=goals',
    },
    {
      kind: 'new',
      title: 'Last month’s money check',
      body: 'Insights now checks last month for things logged twice, fees and interest, bills that went up, bills you didn’t log, refunds still waiting and money friends owe you. It also shows spending that crept up, so you can set a smaller budget or put the difference towards a goal. Free, based on what you logged.',
      link: '/money-check',
    },
    {
      kind: 'new',
      title: 'Can I afford it?',
      body: 'Plan a purchase on the Money tab or in Tools: the price, and EMI, pay now or save up. Finnri shows the month it fits from what you logged and where the room can come from: everyday spending first, then EMIs that end. Pausing an investment is only ever the last option.',
      link: '/plan-purchase',
    },
    {
      kind: 'new',
      title: 'Move money, and see your accounts',
      body: 'Record a transfer between your own accounts (bank to wallet, cash from an ATM): one balance goes down as the other goes up, and it is not counted as spending or income. Every account is now drawn as itself, with a Look instead of a colour. SIPs show what you have actually paid in.',
      link: '/accounts/manage',
    },
    {
      kind: 'fix',
      title: 'Bank and debit card counted twice',
      problem: 'A bank account and its debit card each kept a balance, so Money added the same money twice.',
      fix: 'A debit card or UPI account now says which bank it pays from and uses that bank’s balance. Debit cards also show under Paid with → Bank account.',
    },
    {
      kind: 'fix',
      title: 'Splits with one friend, and invites',
      problem: 'An expense or settle-up with a friend outside a group showed only on your side, and “Friend paid me” asked them to confirm money they had sent. With Finnri closed, a group invite opened Home.',
      fix: 'One-on-one expenses and settle-ups now count for both of you. Money you received is saved straight away and your friend is told. Invites open once Finnri starts.',
    },
  ],
};

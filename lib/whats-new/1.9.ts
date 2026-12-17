import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.9: everything on testing after Play build 20 (1.8), staged as
 * versionCode 21. Bank texts, paste and share (#214, #215, review fixes
 * #236), the re-lock after an hour away and Recents privacy (#227, #229,
 * fixes #235), offline saves that send themselves (#230), a group of one
 * (#233, #235), invite links for members (#231, API finnri-api#175, web
 * finnri-web#76), roster saves that keep late joiners (#234, API
 * finnri-api#178), the stale recurring edit (#232, API finnri-api#177) and
 * the crash screen (#228), plus the phone-pass fixes: Stealth mode on Home
 * (#238), editing an equal split's amount (#239) and set-asides on Accounts
 * (API finnri-api#180). R8 optimisation (#192) and the server-side fixes
 * (API finnri-api#171–#176) change nothing people need to read about.
 */
export const release1_9: WhatsNewRelease = {
  versionCode: 21,
  versionName: '1.9',
  month: '2026-12',
  headline: 'Log bank alerts in a tap, keep Finnri locked while you’re away, and stop losing saves made offline.',
  items: [
    {
      kind: 'new',
      title: 'Bank texts',
      body: 'Paste a bank alert into Profile → Bank texts, or share it to Finnri from your messages app. Finnri reads the amount, date and where it went on your phone, for free. Nothing is saved until you keep it, and refunds and failed payments are never counted as spending.',
      link: '/sms-inbox',
    },
    {
      kind: 'improved',
      title: 'Finnri locks again after an hour away',
      body: 'With an app lock on, it asks for your PIN after an hour in the background, and your money stays hidden in the recent apps screen.',
    },
    {
      kind: 'improved',
      title: 'Offline saves send by themselves',
      body: 'Saves made with no network go through on their own once you’re back online.',
    },
    {
      kind: 'improved',
      title: 'Stealth mode hides every amount on Home',
      body: 'This month’s total and what friends owe you are hidden too.',
    },
    {
      kind: 'fix',
      title: 'Splits and groups',
      problem: 'A group with only you listed friends from other groups, an invite to a group you were already in asked you to join again, and changing the amount of an equal split said the shares didn’t add up.',
      fix: 'A group names only its own people, your invites open the group, and a new amount is split equally again.',
    },
    {
      kind: 'fix',
      title: 'Loans, bills and money set aside',
      problem: 'An edit opened before an autopay went through could add an extra EMI, and money set aside for a goal counted as spending on the Accounts page.',
      fix: 'Finnri asks you to look again when a plan has changed, and set-asides are left out of spending everywhere.',
    },
  ],
};

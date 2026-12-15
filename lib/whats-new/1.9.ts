import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.9: everything on testing after Play build 20 (1.8), staged as
 * versionCode 21. Bank texts, paste and share (#214, #215, review fixes
 * #236), the re-lock after an hour away and Recents privacy (#227, #229,
 * fixes #235), offline saves that send themselves (#230), a group of one
 * (#233, #235), invite links for members (#231, API finnri-api#175, web
 * finnri-web#76), roster saves that keep late joiners (#234, API
 * finnri-api#178), the stale recurring edit (#232, API finnri-api#177) and
 * the crash screen (#228). R8 optimisation (#192) and the server-side fixes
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
      title: 'With an app lock on, Finnri asks for your PIN again after an hour away, and your money stays hidden in the recent apps screen.',
    },
    {
      kind: 'improved',
      title: 'Saves made with no network now send by themselves once you’re back online.',
    },
    {
      kind: 'fix',
      title: 'Groups with only you in them',
      problem: 'Adding an expense to a group nobody had joined yet listed friends from other groups, asked how you paid before who paid, and showed the “only person” prompt every time.',
      fix: 'The split screen names only the group’s people, who paid comes first, and the prompt shows once.',
    },
    {
      kind: 'fix',
      title: 'Group invites and members',
      problem: 'Opening an invite to a group you were already in asked you to join again, and someone who joined while the group was open on your phone could drop off it when you edited the group.',
      fix: 'An invite to your own group opens it, and editing a group never removes anyone you didn’t untick.',
    },
    {
      kind: 'fix',
      title: 'Editing a bill or loan that just changed',
      problem: 'Saving an edit opened before an autopay went through could reopen a finished loan or add an extra EMI.',
      fix: 'Finnri now tells you the plan changed and asks you to look again.',
    },
  ],
};

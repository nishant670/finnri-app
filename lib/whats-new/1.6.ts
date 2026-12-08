import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.6: everything on testing after Play build 17 (1.5), staged as
 * versionCode 18. Refunds recorded on Mark received (app#183, API
 * finnri-api#142), the widget voice fix (#180), the swipeable autopay card
 * (#182, with #186 keeping its edit sheet up), autopay and statement entries
 * editable again (API finnri-api#144), one spoken payment with a split read as
 * one entry plus saved groups in the tray forms (#185, API finnri-api#143), and
 * invites that open the group, on the web too (#181, finnri-web#68). The Saved
 * toast padding (#184) is too small for a card.
 */
export const release1_6: WhatsNewRelease = {
  versionCode: 18,
  versionName: '1.6',
  month: '2026-12',
  headline: 'Got money back? Mark it received and Finnri puts it in your account, and takes it off what your friends owe.',
  items: [
    {
      kind: 'new',
      title: 'Refunds that land back in your money',
      body: 'On a refundable expense, tap Mark received and say how much came back, when, and into which account. Finnri adds it as a Refund entry. On a split bill, each friend’s share goes down in the same ratio, or you can keep it all. Changed your mind? Undo puts everything back.',
    },
    {
      kind: 'fix',
      title: 'Widget voice from a closed app',
      problem: 'With Finnri closed, recording on the widget showed “Reading your recording…” and then nothing.',
      fix: 'Your recording now opens for review every time, even when Finnri wasn’t running.',
    },
    {
      kind: 'improved',
      title: 'Autopay charges, one swipe each',
      body: 'Home’s autopay card names each charge. Swipe right to confirm it or left to fix it. Fix it keeps the charge until you save.',
    },
    {
      kind: 'fix',
      title: 'Edit autopay and statement entries',
      problem: 'Changing an autopay or statement entry, even to add a split, failed with “Source must be manual…”.',
      fix: 'They edit like any other entry now.',
    },
    {
      kind: 'improved',
      title: 'Say the split in the same breath',
      body: '“Rent 32,000, split it in the flat group, paid by cash” is now one split entry, not two. In Check your day, Split lists your saved groups.',
    },
    {
      kind: 'improved',
      title: 'Invites open the group',
      body: 'Joining from an invite takes you straight to that group. Friends without an Android phone can join and add bills on finnri.app.',
    },
  ],
};

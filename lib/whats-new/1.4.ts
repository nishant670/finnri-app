import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.4: everything on testing after Play build 15 (1.3), staged as
 * versionCode 16 (app#154, #155, #158, #159). #157 (product events) changes
 * nothing anyone sees, so it has no card.
 */
export const release1_4: WhatsNewRelease = {
  versionCode: 16,
  versionName: '1.4',
  month: '2026-11',
  headline: 'A new Finnri logo, and a new line to go with it: Track money. Save money.',
  items: [
    {
      kind: 'ui',
      title: 'The new Finnri mark',
      body: 'An F drawn from the ₹ sign, on a coral tile. You’ll see it on your home screen, the widget, the splash and the sign-in screen.',
    },
    {
      kind: 'fix',
      title: 'What’s new before you update',
      problem: 'The update card’s What’s new could show the notes for the version you already had, as if they were the update.',
      fix: 'It now shows the notes for the update on offer, and hides the button when there are none yet.',
    },
    {
      kind: 'improved',
      title: 'View plans opens the plans right there',
      body: 'Tapping View plans on Home opens the plans sheet instead of taking you to a long page.',
    },
  ],
};

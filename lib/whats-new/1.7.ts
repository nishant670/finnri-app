import type { WhatsNewRelease } from './types';

/**
 * Finnri 1.7: everything on testing after Play build 18 (1.6), staged as
 * versionCode 19. "Kept so far" on Home (#195, #196, API finnri-api#148), get
 * your money back from splits: UPI IDs, the private settle link, "I've paid"
 * and "Friends owe you" (#198, API finnri-api#150, finnri-web#70), expenses in
 * a group nobody has joined yet (#200, API finnri-api#152), and the entry
 * sheet fixes (#194, API finnri-api#147). The first-week ritual (#199, API
 * finnri-api#151) ships switched off and only ever shows to new accounts, so
 * it has no card here.
 */
export const release1_7: WhatsNewRelease = {
  versionCode: 19,
  versionName: '1.7',
  month: '2026-12',
  headline: 'See what you kept this month, and get paid back sooner: reminders now carry a link your friend can pay from.',
  items: [
    {
      kind: 'new',
      title: 'Kept so far',
      body: 'Under Spent, Home now shows what you kept out of the income you logged, like “Kept so far ₹18,400 · 42% of your income”. Money you invested counts as kept. No income logged yet? Tap Add income. Insights calls the same figure Kept.',
      link: '/',
    },
    {
      kind: 'new',
      title: 'Get your money back from splits',
      body: 'Add your UPI ID in Edit profile. Remind then sends your friend a private link that shows what they owe and a Pay button that opens their UPI app. They don’t need Finnri. When they tap I’ve paid, you see it in Splits and record it once the money has reached you.',
      link: '/edit-profile',
    },
    {
      kind: 'improved',
      title: 'Friends owe you, on Home',
      body: 'When friends owe you ₹100 or more, Home shows the total. Tap it to open Splits and remind them.',
    },
    {
      kind: 'improved',
      title: 'Pay a friend by UPI',
      body: 'Save a friend’s UPI ID and Settle up can open your UPI app with the amount filled in. Finnri records the payment only after you say it went through.',
    },
    {
      kind: 'fix',
      title: 'Add expenses before anyone joins',
      problem: 'In a new group with only you in it, saving an expense failed with “Choose at least one friend for this split”.',
      fix: 'Add your expenses first and share the invite later. They split equally as people join, until someone settles up or you change the split yourself.',
    },
    {
      kind: 'fix',
      title: 'Entry screen: Paid with, and Back',
      problem: 'EMI instalments, statement lines and card-bill payments showed “Paid with: Not set”. Pressing back from an entry’s past entries left the entry half off the screen.',
      fix: 'Those entries show the card or account they were paid from, and Back returns you to the entry as you left it.',
    },
  ],
};

import { BUNDLED_RELEASES } from '@/lib/whats-new/releases';

/**
 * The API refuses notes that break these rules (finnri-api
 * internal/http/app_releases.go), and `npm run release-notes:publish` then
 * fails at promotion time, after the build that bundles them is already made.
 * 1.9 (versionCode 21) shipped two `improved` titles over 80 characters and
 * a production build had to be cancelled. Keep these numbers in step with the
 * API's `maxRelease*` constants.
 */
const LIMITS = {
  items: 12,
  headline: 140,
  title: 80,
  body: 400,
  problem: 300,
  fix: 300,
} as const;

/** Go's utf8.RuneCountInString, which is what the API measures. */
const runes = (text: string) => Array.from(text).length;

describe.each(BUNDLED_RELEASES.map((release) => [release.versionName, release] as const))(
  'What’s new %s passes the API’s checks',
  (_name, release) => {
    it('has a headline and at most 12 cards', () => {
      expect(release.headline.trim()).not.toBe('');
      expect(runes(release.headline)).toBeLessThanOrEqual(LIMITS.headline);
      expect(release.items.length).toBeLessThanOrEqual(LIMITS.items);
    });

    it.each(release.items.map((item, index) => [index, item] as const))('card %i fits', (_index, item) => {
      expect(item.title.trim()).not.toBe('');
      expect(runes(item.title.trim())).toBeLessThanOrEqual(LIMITS.title);
      expect(runes((item.body ?? '').trim())).toBeLessThanOrEqual(LIMITS.body);
      if (item.kind === 'new' || item.kind === 'ui') {
        expect((item.body ?? '').trim()).not.toBe('');
      }
      if (item.kind === 'fix') {
        expect((item.problem ?? '').trim()).not.toBe('');
        expect((item.fix ?? '').trim()).not.toBe('');
        expect(runes((item.problem ?? '').trim())).toBeLessThanOrEqual(LIMITS.problem);
        expect(runes((item.fix ?? '').trim())).toBeLessThanOrEqual(LIMITS.fix);
      }
    });
  }
);

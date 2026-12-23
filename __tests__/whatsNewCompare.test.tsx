import { render } from '@testing-library/react-native';

import { WhatsNewCard } from '@/components/whats-new/WhatsNewContent';
import { COMPARES } from '@/components/whats-new/compare/ComparePair';
import { releaseToApiPayload } from '@/lib/whats-new/api-payload';
import { BUNDLED_RELEASES, findBundledRelease, type WhatsNewItem } from '@/lib/whats-new/releases';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const homeLook: WhatsNewItem = {
  kind: 'ui',
  title: 'Less on top of Home',
  body: 'Your month, goal and friends still sit on top, in less space.',
  compare: 'home',
};

// C13 (17 Dec): a look change shows the old screen beside the new one.
describe('What’s new before/after card', () => {
  it('draws Before and Now for a live ui card', async () => {
    const screen = await render(<WhatsNewCard item={homeLook} live />);
    // The pair is a picture: screen readers skip it and read the card's text.
    const hidden = { includeHiddenElements: true };
    expect(screen.queryByTestId('whats-new-compare-home')).toBeNull();
    expect(screen.getByTestId('whats-new-compare-home', hidden)).toBeTruthy();
    expect(screen.getByText('Before', hidden)).toBeTruthy();
    expect(screen.getByText('Now', hidden)).toBeTruthy();
    // The old Home's five-line month card, and the new one-line card.
    expect(screen.getByText('Kept so far ₹35,500 · 59% of your income', hidden)).toBeTruthy();
    expect(screen.getByText('spent in December', hidden)).toBeTruthy();
    expect(screen.getByText('Less on top of Home')).toBeTruthy();
  });

  it.each([
    ['insights', 'Needs review', 'What stands out'],
    ['popups', 'Food budget is close', 'Food budget: 87% used'],
  ] as const)('draws the %s pair for 1.11', async (compare, before, now) => {
    const item = findBundledRelease(23)!.items.find((candidate) => candidate.compare === compare)!;
    const screen = await render(<WhatsNewCard item={item} live />);
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId(`whats-new-compare-${compare}`, hidden)).toBeTruthy();
    expect(screen.getAllByText(before, hidden)).toHaveLength(1);
    expect(screen.getAllByText(now, hidden)).toHaveLength(1);
  });

  it('stays text before the update, when the build cannot draw the new screen', async () => {
    const screen = await render(<WhatsNewCard item={homeLook} live={false} />);
    expect(screen.queryByTestId('whats-new-compare-home', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('Less on top of Home')).toBeTruthy();
  });

  it('never sends the pair to the API: notes travel as text', () => {
    const payload = releaseToApiPayload({ versionCode: 99, versionName: '9.9', month: '2026-12', headline: 'h', items: [homeLook] }, false);
    expect(payload.items[0]).not.toHaveProperty('compare');
  });

  it('every pair a bundled release names exists, and only ui cards name one', () => {
    for (const release of BUNDLED_RELEASES) {
      for (const item of release.items) {
        if (!item.compare) continue;
        expect(item.kind).toBe('ui');
        expect(COMPARES[item.compare]).toBeDefined();
      }
    }
  });
});

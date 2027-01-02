import { openness, slotLeft, slotWidth, TAB_BAR } from '@/components/FloatingTabBar';

/**
 * The floating bottom bar's grid (boards R25-TabBar, R25-TabBar-Motion): on a
 * 390 phone the bar is 358 wide with an 8 inset, five tabs share six slots of
 * 57, and the open tab's pill takes two of them.
 */
describe('the floating bar grid', () => {
  const unit = slotWidth(390 - TAB_BAR.side * 2, 5);

  it('gives every tab a 57 slot and the pill two of them', () => {
    expect(unit).toBe(57);
    expect(unit * 2).toBe(114);
    // Five closed slots' worth plus the pill's extra one fill the bar inside its inset.
    expect(unit * 6 + TAB_BAR.inset * 2).toBe(358);
  });

  it('keeps tabs before the pill in place and moves the ones after it one slot over', () => {
    // Home (2) is open: Insights and Money sit at 0 and 57, Splits and Profile after the pill.
    expect([0, 1, 2, 3, 4].map((index) => slotLeft(index, 2, unit))).toEqual([0, 57, 114, 228, 285]);
    // The last tab open: its pill ends exactly at the inset.
    expect(slotLeft(4, 4, unit) + unit * 2).toBe(358 - TAB_BAR.inset * 2);
  });

  it('slides a tab the pill is passing on the same glide', () => {
    // Half-way from Home (2) to Splits (3), Splits has given back half a slot.
    expect(slotLeft(3, 2.5, unit)).toBe(57 * 3.5);
    expect(slotLeft(4, 2.5, unit)).toBe(57 * 5);
    expect(slotLeft(1, 2.5, unit)).toBe(57);
  });

  it('opens only the tab under the pill', () => {
    expect([0, 1, 2, 3, 4].map((index) => openness(index, 2))).toEqual([0, 0, 1, 0, 0]);
    expect(openness(2, 2.5)).toBe(0.5);
    expect(openness(3, 2.5)).toBe(0.5);
    // Jumping from the first tab to the last never opens a tab in between all the way.
    expect(openness(2, 0.4)).toBe(0);
  });
});

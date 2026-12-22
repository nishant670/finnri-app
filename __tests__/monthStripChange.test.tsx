import { glanceComparison } from '@/lib/insight-glance';
import { describeSpendChange, type DashboardResponse } from '@/lib/insights';

/**
 * Device feedback 2026-11-17: Home read "0% less than Oct 1–13" in green and
 * "0% more than Oct 1–13" in red for a month that was level. A change that
 * rounds to 0% now says so in words and in no colour. The line left Home's
 * month card with the cleaner-screens change (17 Dec); Insights still draws it.
 */
describe('describeSpendChange', () => {
  it('names a real change with its direction', () => {
    expect(describeSpendChange(8.2, 'Oct 1–13')).toEqual({
      direction: 'more',
      lead: '8% more',
      rest: 'than Oct 1–13',
    });
    expect(describeSpendChange(-8.2, 'Oct 1–13')).toEqual({
      direction: 'less',
      lead: '8% less',
      rest: 'than Oct 1–13',
    });
  });

  it('says "About the same" for anything that rounds to 0%', () => {
    for (const change of [0, 0.3, -0.3, 0.49, -0.49, -0]) {
      expect(describeSpendChange(change, 'Oct 1–13')).toEqual({
        direction: 'same',
        lead: 'About the same',
        rest: 'as Oct 1–13',
      });
    }
  });

  it('keeps 0.5% as a 1% change, so the words and the number agree', () => {
    expect(describeSpendChange(0.5, 'Oct 1–13').lead).toBe('1% more');
    expect(describeSpendChange(-0.6, 'Oct 1–13').lead).toBe('1% less');
  });

  it('never prints "0%"', () => {
    for (let change = -1; change <= 1; change += 0.05) {
      expect(describeSpendChange(change, 'Oct 1–13').lead).not.toMatch(/^0%/);
    }
  });

  it('treats a missing number as level rather than printing NaN%', () => {
    expect(describeSpendChange(Number.NaN, 'Oct 1–13').direction).toBe('same');
  });

  it('keeps big increases as multipliers', () => {
    expect(describeSpendChange(1353, 'Oct 1–13').lead).toBe('15× more');
  });
});

describe('glanceComparison', () => {
  const dashboard = (spend_change: number) =>
    ({
      summary: { spend_change, spend_change_comparable: true },
      period: { start: '2026-11-01', end: '2026-11-13', comparison_label: 'Nov 1–13 vs Oct 1–13' },
    }) as unknown as DashboardResponse;

  it('says "About the same" instead of "0% more"', () => {
    expect(glanceComparison(dashboard(0.3))).toEqual({
      more: false,
      same: true,
      lead: 'About the same',
      rest: 'as Oct 1–13',
    });
  });

  it('still names a real change', () => {
    expect(glanceComparison(dashboard(-12))).toEqual({
      more: false,
      lead: '12% less',
      rest: 'than Oct 1–13',
    });
  });
});

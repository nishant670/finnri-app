import { joinedGroupRoute, readJoinedGroupParam } from '@/lib/split-joined-group';

describe('landing in the joined group', () => {
  it('carries the group id to Splits', () => {
    expect(joinedGroupRoute(42)).toEqual({ pathname: '/(tabs)/split', params: { groupId: '42' } });
  });

  it('falls back to the Splits list without a usable id', () => {
    for (const id of [undefined, null, 0, -1, 1.5, Number.NaN]) {
      expect(joinedGroupRoute(id)).toBe('/(tabs)/split');
    }
  });

  it('round-trips the id through the param', () => {
    const route = joinedGroupRoute(42);
    expect(typeof route === 'string' ? null : readJoinedGroupParam(route.params.groupId)).toBe(42);
    expect(readJoinedGroupParam(['7', '8'])).toBe(7);
  });

  it('treats a missing or malformed param as no group', () => {
    for (const raw of [undefined, '', 'abc', '0', '-3', '1.5', '1e3', []]) {
      expect(readJoinedGroupParam(raw as string | string[] | undefined)).toBeNull();
    }
  });
});

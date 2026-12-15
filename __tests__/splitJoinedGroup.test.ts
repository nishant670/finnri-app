import { isInSplitGroup, joinedGroupRoute, readJoinedGroupParam } from '@/lib/split-joined-group';
import type { SplitGroup } from '@/lib/splits';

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

describe('already being in the invited group', () => {
  const person = (is_viewer: boolean) => ({ slot: '4', friend_id: 0, name: '', is_viewer });
  const groups = [
    { id: 1, viewer_role: 'owner' },
    { id: 2, viewer_role: 'member', viewer_members: [person(false), person(true)] },
    // Taken off the roster: still listed, with nobody in it marked as them.
    { id: 3, viewer_role: 'member' },
    { id: 4, viewer_role: 'member', viewer_members: [person(false)] },
  ] as SplitGroup[];

  it('holds for the owner and for a member', () => {
    expect(isInSplitGroup(groups, 1)).toBe(true);
    expect(isInSplitGroup(groups, 2)).toBe(true);
  });

  it('does not hold off the roster or out of the group', () => {
    expect(isInSplitGroup(groups, 3)).toBe(false);
    expect(isInSplitGroup(groups, 4)).toBe(false);
    expect(isInSplitGroup(groups, 5)).toBe(false);
  });
});

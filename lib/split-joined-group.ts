import type { SplitGroup } from '@/lib/splits';

/**
 * Landing in the group an invite was for.
 *
 * Joining from an invite used to drop people on the Splits list, which for a
 * first-time user (installed from the invite link, just signed up) is a screen
 * of groups they have never seen. The group id rides to Splits as a search
 * param, and Splits opens that group once it has loaded.
 */
export function joinedGroupRoute(groupId: number | null | undefined) {
  if (typeof groupId !== 'number' || !Number.isSafeInteger(groupId) || groupId <= 0) {
    return '/(tabs)/split' as const;
  }
  return { pathname: '/(tabs)/split', params: { groupId: String(groupId) } } as const;
}

/** The group id from the Splits route's `groupId` param; anything malformed is none. */
export function readJoinedGroupParam(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Whether the viewer is already in this group, its owner included, going by
 * their own list of groups.
 *
 * Being listed is not enough: somebody the owner took off the roster keeps
 * reading the group, so it stays in their list, and a fresh invite is how they
 * get back in. Only a group that names the viewer among its people counts.
 */
export function isInSplitGroup(groups: SplitGroup[], groupId: number): boolean {
  const group = groups.find((candidate) => candidate.id === groupId);
  if (!group) return false;
  return (
    group.viewer_role === 'owner' ||
    (group.viewer_members ?? []).some((member) => member.is_viewer)
  );
}

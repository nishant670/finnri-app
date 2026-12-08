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

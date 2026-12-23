import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Invites the user has said "check later" to.
 *
 * Each invite asks once (owner, 23 Dec 2026). It used to ask again on every
 * launch, which is nagging: the invite is still unread behind the bell, under
 * "Needs you", with the same Accept. So the answer is kept on the phone, not
 * just for the launch.
 *
 * This lives apart from the prompt that uses it so the auth store can clear it
 * on sign-out without the two importing each other.
 */
const DEFERRED_KEY = 'finnri_split_invites_deferred';

/** This launch's answers, so a write that failed still holds until the app closes. */
const deferred = new Set<number>();

export const deferSplitInvite = async (inviteId: number) => {
  deferred.add(inviteId);
  try {
    const stored = await readStored();
    await AsyncStorage.setItem(DEFERRED_KEY, JSON.stringify([...new Set([...stored, ...deferred])]));
  } catch {
    // Asks once more next launch: the safe way to fail.
  }
};

const readStored = async (): Promise<number[]> => {
  try {
    const raw = await AsyncStorage.getItem(DEFERRED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
  } catch {
    return [];
  }
};

export const deferredSplitInvites = async (): Promise<ReadonlySet<number>> =>
  new Set([...(await readStored()), ...deferred]);

/**
 * A deferral belongs to the person who made it. Signing out has to drop them, or
 * the next account on this device inherits an answer it never gave.
 */
export const resetDeferredSplitInvites = async () => {
  deferred.clear();
  try {
    await AsyncStorage.removeItem(DEFERRED_KEY);
  } catch {
    // Invite ids are the invitee's own, so one left behind matches nobody else.
  }
};

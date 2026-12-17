import {
  composerFriendOptions,
  soloGroupFirstStep,
  splitWithNobodyStep,
  computeSplitShares,
  CURRENT_USER_KEY,
  defaultSplitToComposerKeys,
  describeGroupDefaultSplit,
  describeMemberInvites,
  groupComposerMembers,
  groupSplitSlots,
  viewerSplitSlot,
} from '@/lib/split-preferences';
import type { SplitGroup, SplitGroupDefaultSplit } from '@/lib/splits';

const shares = (result: ReturnType<typeof computeSplitShares>) => {
  if (!result.ok) throw new Error(`expected shares, got: ${result.error}`);
  return result.shares;
};

describe('computeSplitShares', () => {
  it('splits equally without losing paise to rounding', () => {
    const result = shares(
      computeSplitShares({
        amount: 100,
        tab: 'equally',
        keys: [CURRENT_USER_KEY, '7', '9'],
        weights: {},
      })
    );

    expect(Object.values(result).reduce((sum, value) => sum + value, 0)).toBeCloseTo(100, 2);
    expect(Object.values(result).sort()).toEqual([33.33, 33.33, 33.34]);
  });

  it('honours a 60/40 percentage split', () => {
    const result = shares(
      computeSplitShares({
        amount: 2500,
        tab: 'percentages',
        keys: [CURRENT_USER_KEY, '4'],
        weights: { [CURRENT_USER_KEY]: '60', '4': '40' },
      })
    );

    expect(result[CURRENT_USER_KEY]).toBe(1500);
    expect(result['4']).toBe(1000);
  });

  it('refuses percentages that do not reach 100', () => {
    const result = computeSplitShares({
      amount: 1000,
      tab: 'percentages',
      keys: [CURRENT_USER_KEY, '4'],
      weights: { [CURRENT_USER_KEY]: '60', '4': '30' },
    });

    expect(result.ok).toBe(false);
  });

  it('treats shares as ratios rather than amounts', () => {
    const result = shares(
      computeSplitShares({
        amount: 900,
        tab: 'shares',
        keys: [CURRENT_USER_KEY, '4'],
        weights: { [CURRENT_USER_KEY]: '2', '4': '1' },
      })
    );

    expect(result[CURRENT_USER_KEY]).toBe(600);
    expect(result['4']).toBe(300);
  });

  it('refuses exact amounts that do not add up to the bill', () => {
    const result = computeSplitShares({
      amount: 1000,
      tab: 'unequally',
      keys: [CURRENT_USER_KEY, '4'],
      weights: { [CURRENT_USER_KEY]: '600', '4': '300' },
    });

    expect(result.ok).toBe(false);
  });
});

describe('describeGroupDefaultSplit', () => {
  const slotLabel = (slot: string) => (slot === 'owner' ? 'Nishant' : 'Priya');

  it('falls back to the equal split when nothing is saved', () => {
    expect(describeGroupDefaultSplit(null, slotLabel)).toBe(
      'Not set — new expenses start split equally'
    );
  });

  it('names the saved percentages', () => {
    const value: SplitGroupDefaultSplit = {
      payer: 'owner',
      tab: 'percentages',
      participants: [
        { slot: 'owner', weight: '60' },
        { slot: '4', weight: '40' },
      ],
    };

    expect(describeGroupDefaultSplit(value, slotLabel)).toBe(
      'Paid by you, split by percentages (Nishant 60%, Priya 40%)'
    );
  });
});

describe('shared group frames', () => {
  const group = {
    id: 1,
    user_id: 9,
    name: 'Home',
    archived: false,
    owner_name: 'Nishant',
    viewer_role: 'member',
    viewer_friend_id: 4,
    members: [
      { id: 1, user_id: 9, group_id: 1, friend_id: 4 },
      { id: 2, user_id: 9, group_id: 1, friend_id: 7 },
    ],
  } as SplitGroup;

  it('marks the member\'s own slot as themselves and names the owner', () => {
    const slots = groupSplitSlots(
      group,
      (friendId) => (friendId === 4 ? 'Priya' : 'Arjun'),
      () => '',
      'Priya',
      'priya@example.com'
    );

    expect(slots.map((slot) => [slot.key, slot.label])).toEqual([
      ['owner', 'Nishant'],
      ['4', 'Priya'],
      ['7', 'Arjun'],
    ]);
    expect(viewerSplitSlot(group)).toBe('4');
  });

  it('translates a default through the member\'s own rows, owner included', () => {
    // The reported bug: a group set to 60/40 came out 50/50 on the member's
    // phone. Every default names the owner, the member had no row for them, so
    // the whole default was refused and silently replaced with an equal split.
    // `viewer_slot_friends` is the server's translation of the roster into rows
    // this member owns, which is what makes the owner expressible at all.
    const linked = {
      ...group,
      viewer_slot_friends: { owner: 21, '7': 22 },
    } as SplitGroup;

    expect(
      defaultSplitToComposerKeys(linked, {
        payer: 'owner',
        tab: 'percentages',
        participants: [
          { slot: 'owner', weight: '60' },
          { slot: '4', weight: '40' },
        ],
      })
    ).toEqual({
      // The owner is friend row 21 in this member's list; slot 4 is the member
      // herself, so she is "you". The payer is *not* carried over from the
      // stored default: a ratio outlives one evening and the person who laid
      // the money out does not, so whoever is entering the expense is the payer.
      payerKey: CURRENT_USER_KEY,
      participantKeys: ['21', CURRENT_USER_KEY],
      weights: { '21': '60', [CURRENT_USER_KEY]: '40' },
    });
  });

  it('anchors the payer on whoever is composing, whatever the default stored', () => {
    // The reported bug: on the member's phone the composer opened pre-set to
    // "Nishant Munjal paid" for an expense she was entering because she had
    // paid for it — and, because the mirror-to-transaction step only fires when
    // the composer's author is the payer, recorded no spend of hers either.
    const linked = {
      ...group,
      viewer_slot_friends: { owner: 21, '7': 22 },
    } as SplitGroup;

    const asMember = defaultSplitToComposerKeys(linked, {
      payer: 'owner',
      tab: 'equally',
      participants: [{ slot: 'owner' }, { slot: '4' }],
    });
    expect(asMember?.payerKey).toBe(CURRENT_USER_KEY);

    const ownerView = {
      ...group,
      viewer_role: 'owner',
      viewer_friend_id: null,
    } as SplitGroup;
    const asOwner = defaultSplitToComposerKeys(ownerView, {
      payer: '4',
      tab: 'equally',
      participants: [{ slot: 'owner' }, { slot: '4' }],
    });
    expect(asOwner?.payerKey).toBe(CURRENT_USER_KEY);
  });

  it('still refuses a default naming somebody the member has no row for', () => {
    // A member who has left: the slot survives in the stored default but no
    // longer translates. Half-applying it would silently change the numbers.
    const linked = { ...group, viewer_slot_friends: { owner: 21 } } as SplitGroup;

    expect(
      defaultSplitToComposerKeys(linked, {
        payer: 'owner',
        tab: 'equally',
        participants: [{ slot: 'owner' }, { slot: '7' }],
      })
    ).toBeNull();
  });

  it('refuses everything while a member has no translations at all', () => {
    // A group joined before slot links existed, not yet healed by a read.
    expect(
      defaultSplitToComposerKeys(group, {
        payer: 'owner',
        tab: 'equally',
        participants: [{ slot: 'owner' }, { slot: '4' }],
      })
    ).toBeNull();
  });

  it('offers a member the roster in their own namespace, never themselves', () => {
    const linked = {
      ...group,
      viewer_slot_friends: { owner: 21, '7': 22 },
    } as SplitGroup;

    // Slot 4 is the member herself and is deliberately absent: offering it back
    // is what put two copies of her in a two-person split.
    expect(groupComposerMembers(linked)).toEqual([{ friend_id: 21 }, { friend_id: 22 }]);
  });

  it('offers the owner their own membership rows unchanged', () => {
    const ownerView = {
      ...group,
      viewer_role: 'owner',
      viewer_friend_id: null,
    } as SplitGroup;

    expect(groupComposerMembers(ownerView)).toEqual([{ friend_id: 4 }, { friend_id: 7 }]);
  });

  it('says "no group" rather than "an empty group" when nothing is chosen', () => {
    // The composer falls through to the whole friends list on undefined; an
    // empty array would mean a real group with nobody in it.
    expect(groupComposerMembers(null)).toBeUndefined();
  });

  it('translates a default the owner can express into composer keys', () => {
    const ownerGroup = { ...group, viewer_role: 'owner', viewer_friend_id: null } as SplitGroup;

    expect(
      defaultSplitToComposerKeys(ownerGroup, {
        payer: 'owner',
        tab: 'percentages',
        participants: [
          { slot: 'owner', weight: '60' },
          { slot: '4', weight: '40' },
        ],
      })
    ).toEqual({
      payerKey: CURRENT_USER_KEY,
      participantKeys: [CURRENT_USER_KEY, '4'],
      weights: { [CURRENT_USER_KEY]: '60', '4': '40' },
    });
  });
});

/**
 * There is one delivery channel and it only reaches people who already use
 * Finnri: an in-app notification. No mail server, no SMS provider. So this
 * message has exactly one job — say which of the two happened, by name — and
 * the thing it must never do is let somebody believe a message went out when
 * nothing left the device.
 *
 * That belief is what the reported mess was built on: the person never turned
 * up, the owner added them again under a different address, and the ledger
 * ended up holding two of them.
 */
describe('describeMemberInvites', () => {
  it('says nothing when nobody was added', () => {
    expect(describeMemberInvites([])).toBeNull();
  });

  it('says who really was reached, and that they still have to accept', () => {
    // The one true delivery: they are on Finnri, so the invite is genuinely
    // sitting in their notifications.
    const message = describeMemberInvites([
      { friend_id: 4, name: 'Priya', status: 'notified' },
    ]);

    expect(message).toContain('Priya already uses Finnri');
    expect(message).toContain('waiting in their notifications');
    expect(message).toContain('they only see the group once they accept');
    // Nothing to share: the invite reached them, so the owner is not sent off
    // to do a job that is already done.
    expect(message).not.toContain('share an invite link');
  });

  it('never implies somebody was reached when they could not be', () => {
    const message = describeMemberInvites([
      { friend_id: 7, name: 'Flatmate', status: 'no_contact' },
    ]);

    expect(message).toContain('no email or phone saved');
    expect(message).toContain('share an invite link with them');
    expect(message).not.toContain('waiting in their notifications');
  });

  it('says outright that nothing is sent, whenever a link has to be shared', () => {
    // The sentence the whole mess turned on. Without it the user reasonably
    // assumes the address they typed is the address it went to.
    for (const status of ['invite_created', 'no_contact'] as const) {
      const message = describeMemberInvites([{ friend_id: 9, name: 'Arjun', status }]);

      expect(message).toContain('Finnri does not send emails or texts');
    }
  });

  it('separates people without an account from people without contact details', () => {
    const message = describeMemberInvites([
      { friend_id: 4, name: 'Priya', status: 'notified' },
      { friend_id: 7, name: 'Flatmate', status: 'no_contact' },
      { friend_id: 9, name: 'Arjun', status: 'invite_created' },
    ]);

    expect(message).toContain('Priya already uses Finnri');
    expect(message).toContain('Flatmate has no email or phone');
    expect(message).toContain('Arjun is not on Finnri yet');
    // The unreachable friend must not be listed twice under two headings.
    expect(message).not.toContain('Flatmate is not on Finnri yet');
  });
});

describe('a group nobody else has joined', () => {
  const friends = [{ id: 7, name: 'Biwi' }, { id: 8, name: 'Rahul' }];
  const friendById = new Map(friends.map((friend) => [friend.id, friend]));
  const solo = { id: 1, viewer_role: 'owner', members: [] } as unknown as Parameters<typeof composerFriendOptions>[0];

  it('names nobody on the split screen, not every friend', () => {
    expect(composerFriendOptions(solo, friends, friendById)).toEqual([]);
    expect(composerFriendOptions(null, friends, friendById)).toEqual(friends);
    const withRahul = { ...solo, members: [{ friend_id: 8 }] } as unknown as typeof solo;
    expect(composerFriendOptions(withRahul, friends, friendById)).toEqual([friends[1]]);
  });

  it('asks the owner about people before the first expense only', () => {
    const owner = { groupHasMembers: false, canManage: true, hasFriends: true };
    expect(soloGroupFirstStep({ ...owner, groupHasExpenses: false })).toBe('ask');
    expect(soloGroupFirstStep({ ...owner, groupHasExpenses: true })).toBe('add_expense');
    expect(soloGroupFirstStep({ ...owner, hasFriends: false, groupHasExpenses: true })).toBe('add_expense');
    expect(soloGroupFirstStep({ ...owner, groupHasMembers: true, groupHasExpenses: false })).toBe('add_expense');
    expect(soloGroupFirstStep({ groupHasMembers: false, canManage: false, hasFriends: false, groupHasExpenses: false })).toBe('add_friend');
  });
});

describe('splitWithNobodyStep', () => {
  const managed = { name: 'Goa', viewer_can_manage: true };
  const joined = { name: 'Goa', viewer_can_manage: false };

  it('stays out of the way when somebody else can be named', () => {
    expect(splitWithNobodyStep({ othersCount: 1, group: joined, canChangeGroup: false })).toBeNull();
    expect(splitWithNobodyStep({ othersCount: 2, group: null, canChangeGroup: true })).toBeNull();
  });

  it('splits with the whole group only in a group the user manages', () => {
    expect(splitWithNobodyStep({ othersCount: 0, group: managed, canChangeGroup: false })).toEqual({
      kind: 'split_with_group',
    });
  });

  it('sends someone with no group and no friends to add a friend', () => {
    expect(splitWithNobodyStep({ othersCount: 0, group: null, canChangeGroup: true })).toMatchObject({
      kind: 'nobody',
      canAddFriend: true,
    });
  });

  it("tells a member of someone else's empty group where to go instead", () => {
    const free = splitWithNobodyStep({ othersCount: 0, group: joined, canChangeGroup: true });
    expect(free).toMatchObject({ kind: 'nobody', canAddFriend: false });
    expect(free?.kind === 'nobody' && free.message).toMatch(/only its owner can add people/);
    expect(free?.kind === 'nobody' && free.message).toMatch(/choose No group or another group/);

    const locked = splitWithNobodyStep({ othersCount: 0, group: joined, canChangeGroup: false });
    expect(locked?.kind === 'nobody' && locked.message).toMatch(/Ask them to add people/);
  });
});

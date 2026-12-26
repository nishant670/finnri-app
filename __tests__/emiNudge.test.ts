import { Linking, Platform, Share } from 'react-native';

import {
  emiInviteMessage,
  emiNudgeMessage,
  nudgeFriendAboutEMI,
  whatsAppChatLink,
  whatsAppNumber,
  type EMINudge,
} from '@/lib/split-remind';

/**
 * The WhatsApp nudge for one month of a friend's EMI: the fallback for a
 * reminder nobody saw. Finnri writes the words; the owner sends them.
 */

const nudge = (over: Partial<EMINudge> = {}): EMINudge => ({
  friendName: 'Rahul Sharma',
  label: 'EMI 2 of 6',
  title: 'Phone for mom',
  amount: 5000,
  payBy: '2027-02-05',
  overdue: true,
  ...over,
});

describe('emiNudgeMessage', () => {
  it('names the EMI, the amount and the date', () => {
    expect(emiNudgeMessage(nudge())).toBe(
      'Hi Rahul, EMI 2 of 6 for Phone for mom (₹5,000) was due on 5 Feb. You can see the schedule and mark it paid in Finnri.'
    );
  });

  it('says “is due” before the date has passed', () => {
    expect(emiNudgeMessage(nudge({ overdue: false }))).toContain('(₹5,000) is due on 5 Feb.');
  });

  it('adds the link when there is one to open', () => {
    expect(emiNudgeMessage(nudge({ link: ' https://finnri.app/invite/split/abc ' }))).toMatch(
      /mark it paid in Finnri: https:\/\/finnri\.app\/invite\/split\/abc$/
    );
  });

  it('still reads right with no title and no name', () => {
    expect(emiNudgeMessage(nudge({ friendName: ' ', title: ' ' }))).toBe(
      'Hi there, EMI 2 of 6 (₹5,000) was due on 5 Feb. You can see the schedule and mark it paid in Finnri.'
    );
  });
});

describe('whatsAppNumber', () => {
  it('reads the ways people save an Indian mobile number as one number', () => {
    expect(whatsAppNumber('98765 43210')).toBe('919876543210');
    expect(whatsAppNumber('098765-43210')).toBe('919876543210');
    expect(whatsAppNumber('+91 98765 43210')).toBe('919876543210');
    expect(whatsAppNumber('91 98765 43210')).toBe('919876543210');
    expect(whatsAppNumber('0091 98765 43210')).toBe('919876543210');
  });

  it('keeps a number from another country as written', () => {
    expect(whatsAppNumber('+1 (415) 555-0132')).toBe('14155550132');
  });

  it('gives nothing for what is not a mobile number', () => {
    expect(whatsAppNumber('')).toBeNull();
    expect(whatsAppNumber(undefined)).toBeNull();
    expect(whatsAppNumber('12345')).toBeNull();
    // A ten-digit landline does not start with 6 to 9.
    expect(whatsAppNumber('2345678901')).toBeNull();
    expect(whatsAppNumber('+12')).toBeNull();
  });
});

describe('whatsAppChatLink', () => {
  it('opens that person’s chat with the message typed in', () => {
    expect(whatsAppChatLink('98765 43210', 'Hi Rahul, ₹5,000 & more')).toBe(
      `https://wa.me/919876543210?text=${encodeURIComponent('Hi Rahul, ₹5,000 & more')}`
    );
  });

  it('is nothing without a usable number', () => {
    expect(whatsAppChatLink(null, 'Hi')).toBeNull();
  });
});

describe('nudgeFriendAboutEMI', () => {
  let openURL: jest.SpyInstance;
  let share: jest.SpyInstance;

  beforeEach(() => {
    // React Native's Jest setup already serves these as mocks, so a spy is the
    // same function each time: its calls are cleared by hand.
    openURL = jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(true);
    share = jest.spyOn(Share, 'share').mockReset().mockResolvedValue({ action: Share.sharedAction });
  });

  it('opens the friend’s WhatsApp chat when their number is saved', async () => {
    expect(await nudgeFriendAboutEMI(nudge(), '98765 43210')).toBe('whatsapp');
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/919876543210\?text=Hi%20Rahul/));
    expect(share).not.toHaveBeenCalled();
  });

  it('uses the share sheet when no number is saved', async () => {
    expect(await nudgeFriendAboutEMI(nudge(), '')).toBe('share');
    expect(openURL).not.toHaveBeenCalled();
    expect(share).toHaveBeenCalledWith({ message: emiNudgeMessage(nudge()) });
  });

  it('falls back to the share sheet when the chat will not open', async () => {
    openURL.mockRejectedValue(new Error('no handler'));
    expect(await nudgeFriendAboutEMI(nudge(), '98765 43210')).toBe('share');
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('is unsure on Android, whose share sheet always says shared', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      expect(await nudgeFriendAboutEMI(nudge(), '')).toBe('unsure');
      expect(await nudgeFriendAboutEMI(nudge(), '98765 43210')).toBe('whatsapp');
    } finally {
      os.restore();
    }
  });

  it('says nothing was sent when the share sheet is closed or fails', async () => {
    share.mockResolvedValue({ action: Share.dismissedAction });
    expect(await nudgeFriendAboutEMI(nudge(), null)).toBe('none');
    share.mockRejectedValue(new Error('share failed'));
    expect(await nudgeFriendAboutEMI(nudge(), null)).toBe('none');
  });
});

describe('emiInviteMessage', () => {
  it('carries the EMI and the invite link', () => {
    expect(
      emiInviteMessage({
        friendName: 'Rahul Sharma',
        title: 'Phone for mom',
        monthlyAmount: 5000,
        link: 'https://finnri.app/invite/split/abc',
      })
    ).toBe(
      "Hi Rahul, I've added the EMI for Phone for mom (₹5,000 a month) to Finnri so we can both see the schedule and what's paid. Join here, the link works for 3 days: https://finnri.app/invite/split/abc"
    );
  });

  it('says the amount asked for, not a month, once the rest was asked for', () => {
    expect(
      emiInviteMessage({
        friendName: 'Rahul Sharma',
        title: 'Phone for mom',
        monthlyAmount: 5000,
        rest: { amount: 20000, payBy: '2026-12-30' },
        link: 'https://finnri.app/invite/split/abc',
      })
    ).toContain('(₹20,000 by 30 Dec) to Finnri');
  });
});

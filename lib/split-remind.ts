import { Linking, Platform, Share } from 'react-native';

import { formatDayMonth } from './datetime';
import { formatMoney } from './money';
import { INVITE_LINK_LIFETIME } from './split-invite-link';
import { remindMessageWithLink } from './split-share';
import { fromISODate } from './statement-dates';

/**
 * The words a reminder sends (P25): who, how much, friendly and guilt-free.
 * The same words as Remind with a link (`remindMessageWithLink`), without it.
 */
export const remindMessage = (friendName: string, amount: number) =>
  remindMessageWithLink(friendName, amount, null);

/**
 * "Remind" opens the phone's share sheet with that message, so it goes out
 * on WhatsApp, SMS or wherever the two of them talk. Finnri sends nothing
 * itself.
 */
export const remindFriend = async (friendName: string, amount: number) => {
  try {
    await Share.share({ message: remindMessage(friendName, amount) });
  } catch {
    // Closing the sheet, or a share target failing, is not an app error.
  }
};

/* ------------------------------------------------------------------ *
 * Friend's EMI: the WhatsApp nudge
 * ------------------------------------------------------------------ */

export type EMINudge = {
  friendName: string;
  /** "EMI 2 of 6" */
  label: string;
  /** What was bought: "Phone for mom". */
  title: string;
  amount: number;
  /** The month's pay-by date, `YYYY-MM-DD`. */
  payBy: string;
  /** Past its pay-by date, so the message says "was due". */
  overdue: boolean;
  /** A link the friend can open: the group's invite when they are not on Finnri. */
  link?: string | null;
};

/**
 * The nudge's words: which EMI, how much, and when. Specific where the plain
 * reminder is general, because "EMI 2 of 6, ₹5,000, due 5 Feb" is something
 * the friend can check and act on, and "you owe me money" is not.
 *
 * Factual on purpose: "is due" and "was due", never more than that.
 */
export const emiNudgeMessage = (nudge: EMINudge) => {
  const firstName = nudge.friendName.trim().split(/\s+/)[0] || 'there';
  const day = formatDayMonth(fromISODate(nudge.payBy));
  const when = nudge.overdue ? `was due on ${day}` : `is due on ${day}`;
  const what = nudge.title.trim() ? ` for ${nudge.title.trim()}` : '';
  const where = nudge.link?.trim()
    ? `You can see the schedule and mark it paid in Finnri: ${nudge.link.trim()}`
    : 'You can see the schedule and mark it paid in Finnri.';
  return `Hi ${firstName}, ${nudge.label}${what} (${formatMoney(nudge.amount)}) ${when}. ${where}`;
};

/**
 * A saved phone number as WhatsApp wants it: digits only, country code first.
 *
 * Friends are saved the way people type numbers, so "98765 43210",
 * "098765 43210" and "+91 98765-43210" all have to come out the same. A bare
 * ten-digit number is taken as Indian, which is who Finnri is for. Anything
 * that does not look like a mobile number gives null, and the caller falls
 * back to the share sheet rather than opening a chat with a stranger.
 */
export const whatsAppNumber = (phone?: string | null): string | null => {
  const raw = phone?.trim() ?? '';
  if (!raw) return null;
  const international = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  if (international) return digits.length >= 8 && digits.length <= 15 ? digits : null;
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
};

/** The link that opens one person's WhatsApp chat with the message typed in. */
export const whatsAppChatLink = (phone: string | null | undefined, message: string): string | null => {
  const number = whatsAppNumber(phone);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : null;
};

export type NudgeChannel = 'whatsapp' | 'share' | 'unsure' | 'none';

/**
 * Sends the owner to the friend's WhatsApp chat with the nudge written, when
 * the friend's number is saved; to the share sheet when it is not, or when
 * WhatsApp will not open. Finnri sends nothing itself.
 *
 * Says which way it went, and `none` when the share sheet was closed without
 * sending, so the caller records a nudge only when one may have gone out.
 * Android's share sheet never says which, so there it is `unsure` and the
 * caller asks.
 */
export const nudgeFriendAboutEMI = async (
  nudge: EMINudge,
  friendPhone?: string | null,
): Promise<NudgeChannel> => {
  const message = emiNudgeMessage(nudge);
  const link = whatsAppChatLink(friendPhone, message);
  if (link) {
    try {
      await Linking.openURL(link);
      return 'whatsapp';
    } catch {
      // No WhatsApp and no browser to hand the link to: use the share sheet.
    }
  }
  try {
    const result = await Share.share({ message });
    if (result.action === Share.dismissedAction) return 'none';
    return Platform.OS === 'android' ? 'unsure' : 'share';
  } catch {
    return 'none';
  }
};

/** The words that go with an EMI's invite link, for a friend not on Finnri yet. */
export const emiInviteMessage = (invite: {
  friendName: string;
  title: string;
  monthlyAmount: number;
  /** Set once the owner asked for the rest at once: there are no months then. */
  rest?: { amount: number; payBy: string } | null;
  link: string;
}) => {
  const firstName = invite.friendName.trim().split(/\s+/)[0] || 'there';
  const what = invite.title.trim() ? ` for ${invite.title.trim()}` : '';
  const terms = invite.rest
    ? `${formatMoney(invite.rest.amount)} by ${formatDayMonth(fromISODate(invite.rest.payBy))}`
    : `${formatMoney(invite.monthlyAmount)} a month`;
  return `Hi ${firstName}, I've added the EMI${what} (${terms}) to Finnri so we can both see the schedule and what's paid. Join here, the link works for ${INVITE_LINK_LIFETIME}: ${invite.link}`;
};

/** Opens the share sheet with the EMI's invite link. */
export const shareEMIInvite = async (invite: Parameters<typeof emiInviteMessage>[0]) => {
  try {
    await Share.share({ message: emiInviteMessage(invite) });
  } catch {
    // Closing the sheet is not an error.
  }
};

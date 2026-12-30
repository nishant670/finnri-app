import type { AppNotification } from './notifications';

/**
 * Types that ask the user to do something (P45, board R10-Notif-Proposals,
 * following R10-Kinds). Everything else is an update: worth knowing, with
 * nothing to do.
 */
const NEEDS_YOU_TYPES = new Set([
  'account.needs_setup',
  'card_statement.statement_expected',
  'card_statement.itemize_pending',
  'card_statement.due_soon',
  'card_statement.due_today',
  'card_statement.overdue',
  'subscription.due',
  'subscription.overdue',
  'subscription.cancel',
  'subscription.autopay',
  'refund.due',
  'split.settlement.recorded',
  'split.group_invite.received',
  // Friend's EMI, the friend's side: a request to answer and a month to pay.
  'split.emi.request',
  // Two friends' EMIs against each other: they asked, the reader answers.
  'split.emi.offset_request',
  'split.emi.due_soon',
  'split.emi.due',
  'split.emi.overdue',
  // SPL-AUTOREMIND: a reminder is ready for the user to send to a friend.
  'split.reminder.nudge',
]);

export const needsYou = (notification: AppNotification) => NEEDS_YOU_TYPES.has(notification.type);

/**
 * One row per job (P46): every reminder about the same thing, newest first.
 * "SBI simply save bill" reminded three times is one row that says so, and
 * accounts to finish or settle-ups to answer stack under one heading.
 */
export type NotificationJob = {
  key: string;
  /** Newest first; `items[0]` is the one the row shows. */
  items: AppNotification[];
  /** For a stack that is several things, not one thing reminded often. */
  stackTitle: string | null;
};

/**
 * The reminders that are the same job at different stages: a bill coming up,
 * due today and overdue is one bill to pay. Anything else about the same
 * thing (a card's statement to add, a subscription's cancel-by) is a job of
 * its own.
 */
const STAGE_OF_SAME_JOB: Record<string, string> = {
  'subscription.due': 'subscription.payment',
  'subscription.overdue': 'subscription.payment',
  'card_statement.due_soon': 'card_statement.payment',
  'card_statement.due_today': 'card_statement.payment',
  'card_statement.overdue': 'card_statement.payment',
  // One month of a friend's EMI: all three reminders carry the month's link.
  'split.emi.due_soon': 'split.emi.payment',
  'split.emi.due': 'split.emi.payment',
  'split.emi.overdue': 'split.emi.payment',
};

/**
 * Links that do not name one thing. Reminders from before subscription links
 * named their subscription all point at "/subscriptions", so they must not be
 * stacked as if they were about one payment.
 */
const GENERIC_LINKS = new Set(['/subscriptions', '/notifications']);

/** What makes two notifications the same job. */
const jobKey = (notification: AppNotification) => {
  switch (notification.type) {
    case 'account.needs_setup':
      return 'account.needs_setup';
    case 'split.settlement.recorded':
      return 'split.settlement.recorded';
    case 'subscription.autopay':
      // Every autopay charge waiting for a look is one job: confirm them. Each
      // keeps its own Confirm / Fix it inside the stack (2026-11-13).
      return 'subscription.autopay';
    default: {
      const url = notification.action_url;
      if (!url || GENERIC_LINKS.has(url)) return `id:${notification.id}`;
      return `${STAGE_OF_SAME_JOB[notification.type] ?? notification.type}:${url}`;
    }
  }
};

const NUMBER_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const countWord = (count: number) => NUMBER_WORDS[count] ?? String(count);

const stackTitleFor = (key: string, count: number): string | null => {
  if (count < 2) return null;
  if (key === 'account.needs_setup') return `Finish setting up ${count} accounts`;
  if (key === 'split.settlement.recorded') return `${countWord(count)} settle-ups are waiting for your OK`;
  if (key === 'subscription.autopay') return `${countWord(count)} autopay charges to confirm`;
  return null;
};

const byNewest = (a: AppNotification, b: AppNotification) =>
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime();

/**
 * The screen's two sections (P45): what needs you, as one row per job, and
 * updates, newest first. Anything the server marked resolved — the bill paid,
 * the settle-up answered — is gone from both (P49).
 */
export const buildNotificationSections = (notifications: AppNotification[]) => {
  const live = notifications.filter((notification) => !notification.resolved_at).sort(byNewest);
  const jobs = new Map<string, AppNotification[]>();
  const updates: AppNotification[] = [];
  live.forEach((notification) => {
    if (!needsYou(notification)) {
      updates.push(notification);
      return;
    }
    const key = jobKey(notification);
    jobs.set(key, [...(jobs.get(key) ?? []), notification]);
  });
  const needs: NotificationJob[] = [...jobs.entries()]
    .map(([key, items]) => ({
      key,
      items,
      stackTitle: stackTitleFor(key, items.length),
    }))
    .sort(byUrgency);
  return { needs, updates };
};

/**
 * How many jobs "Needs you" shows before "See all" (2026-11-13). Sixteen jobs
 * in a row pushed Updates a long scroll down, where nobody saw it.
 */
export const NEEDS_YOU_PREVIEW = 3;

const OVERDUE_TYPES = new Set(['card_statement.overdue', 'subscription.overdue', 'split.emi.overdue']);
const DUE_TODAY_TYPES = new Set(['card_statement.due_today', 'split.emi.due']);

/** 0 is most urgent: late, then due today, then has a due date, then the rest. */
const urgencyRank = (job: NotificationJob) =>
  Math.min(
    ...job.items.map((item) =>
      OVERDUE_TYPES.has(item.type) ? 0 : DUE_TODAY_TYPES.has(item.type) ? 1 : item.due_date ? 2 : 3
    )
  );

const earliestDue = (job: NotificationJob) =>
  job.items.reduce<string | null>(
    (earliest, item) => (item.due_date && (!earliest || item.due_date < earliest) ? item.due_date : earliest),
    null
  );

/**
 * The order "Needs you" reads in, so the few it shows first are the ones that
 * cannot wait: overdue, then due today, then the soonest due, then the newest.
 * The server's newest-first order put a fresh "add details" above a bill
 * already late.
 */
const byUrgency = (a: NotificationJob, b: NotificationJob) => {
  const rank = urgencyRank(a) - urgencyRank(b);
  if (rank !== 0) return rank;
  const dueA = earliestDue(a);
  const dueB = earliestDue(b);
  if (dueA && dueB && dueA !== dueB) return dueA < dueB ? -1 : 1;
  return byNewest(a.items[0], b.items[0]);
};

/**
 * What an autopay notice charged, for its line in a stack: "Zee Entertainment"
 * and ₹399. Newer notices carry the amount; older ones only say it in the body
 * ("Added Zee Entertainment for ₹399 from SBI simply save. Confirm it…").
 */
export const autopayCharge = (notification: AppNotification): { name: string; amount: number | null } => {
  const match = notification.body?.match(/^Added (.+?) for ₹\s?([\d,]+(?:\.\d+)?) from /);
  const stated = notificationAmount(notification);
  if (!match) return { name: notification.body || notification.title, amount: stated };
  return { name: match[1], amount: stated ?? Number(match[2].replace(/,/g, '')) };
};

/** A reminder's amount as a number, or null (P48). */
export const notificationAmount = (notification: AppNotification): number | null => {
  const value = Number(notification.amount);
  return notification.amount != null && Number.isFinite(value) && value > 0 ? value : null;
};

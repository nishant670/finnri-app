import type { EntryForm } from '@/components/transactions/TransactionFormModal';

/**
 * What "One total" leaves behind (audit UX-11; the owner's call on 17 Dec 2026
 * was to warn, not to block).
 *
 * Folding a tray into one transaction keeps the money and puts the breakdown
 * in the note, but a split, a refund, an event, a tag, a bill photo or a
 * repeat belongs to one row, and the fold drops it (`mergeDayIntoOne`,
 * `mergeBillsIntoOne`). This works out what would be dropped by comparing the
 * rows with the total they fold into, so it stays right if a merge starts
 * keeping more. Pure: both trays show the result in `OneTotalLossNotice`.
 */

export type OneTotalLossKind = 'split' | 'refund' | 'event' | 'tag' | 'photo' | 'repeat';

export type OneTotalLoss = {
  kind: OneTotalLossKind;
  /** The titles of the rows that lose it, in tray order. */
  rows: string[];
};

const refundOf = (form: EntryForm) => {
  const amount = Number((form.refundableAmount ?? '').replace(/,/g, '').trim());
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

/**
 * "General" is the form's default, not a tag the person picked: the form itself
 * treats it as no tag, and every row starts with it.
 */
const tagOf = (form: EntryForm) => {
  const tag = (form.tag ?? '').trim();
  return tag === 'General' ? '' : tag;
};

/**
 * One row can be the one the total took a value from (the bill tray keeps the
 * bigger bill's photo and refund), so the first row that matches the total is
 * kept and only the others count as lost.
 */
const allButTheOneKept = <T>(
  parts: EntryForm[],
  valueOf: (form: EntryForm) => T | null,
  kept: T | null
): EntryForm[] => {
  let keptSeen = kept === null;
  return parts.filter((form) => {
    const value = valueOf(form);
    if (value === null) return false;
    if (!keptSeen && value === kept) {
      keptSeen = true;
      return false;
    }
    return true;
  });
};

/** What the rows carry that the total they fold into does not. */
export const oneTotalLosses = (parts: EntryForm[], merged: EntryForm | null): OneTotalLoss[] => {
  if (!merged || parts.length === 0) return [];
  const lost: Record<OneTotalLossKind, EntryForm[]> = {
    split: merged.splitEnabled ? [] : parts.filter((form) => form.splitEnabled),
    refund: allButTheOneKept(parts, (form) => refundOf(form) || null, refundOf(merged) || null),
    // Rows in the event (or with the tag) the total keeps lose nothing.
    event: parts.filter((form) => form.eventId != null && form.eventId !== merged.eventId),
    tag: parts.filter((form) => tagOf(form) !== '' && tagOf(form) !== tagOf(merged)),
    photo: allButTheOneKept(parts, (form) => form.attachment || null, merged.attachment || null),
    repeat: merged.subscriptionEnabled ? [] : parts.filter((form) => form.subscriptionEnabled),
  };
  return (Object.keys(lost) as OneTotalLossKind[])
    .filter((kind) => lost[kind].length > 0)
    .map((kind) => ({ kind, rows: lost[kind].map((form) => form.title.trim()) }));
};

const LOSS_NAMES: Record<OneTotalLossKind, string> = {
  split: 'the split',
  refund: 'the refund',
  event: 'the event',
  tag: 'the tag',
  photo: 'the photo',
  repeat: 'the repeat',
};

const listed = (phrases: string[]) =>
  phrases.length <= 1 ? (phrases[0] ?? '') : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;

/**
 * The warning, in one sentence: "One total won't keep the split on Dinner and
 * the event on 3 expenses. Save separately to keep them." A single row is
 * named; more are counted, so ten rows never make a paragraph.
 */
export const oneTotalLossMessage = (
  losses: OneTotalLoss[],
  rowNoun: { one: string; many: string } = { one: 'expense', many: 'expenses' }
): string | null => {
  if (losses.length === 0) return null;
  const phrases = losses.map(({ kind, rows }) => {
    const where = rows.length === 1 ? rows[0] || `1 ${rowNoun.one}` : `${rows.length} ${rowNoun.many}`;
    return `${LOSS_NAMES[kind]} on ${where}`;
  });
  const single = losses.length === 1 && losses[0].rows.length === 1;
  return `One total won't keep ${listed(phrases)}. Save separately to keep ${single ? 'it' : 'them'}.`;
};

import { Transaction } from '@/types/transaction';

import { deriveSectionMeta, groupTransactionsBySection, isAmountSort, type TransactionSort } from './transactions';
import type { Transfer } from './transfers';

export type TransactionListItem =
  | {
      kind: 'day';
      key: string;
      title: string;
      /** Null when the day may carry on into a page that has not loaded yet. */
      total: number | null;
      /** The first heading has nothing above it to keep its distance from. */
      first: boolean;
    }
  | {
      kind: 'row';
      key: string;
      transaction: Transaction;
      /** Rows above this one, down the whole list — what the entrance staggers by. */
      position: number;
      /**
       * Where the row falls in its day's card (board R3-List): the first one
       * draws the card's top edge, the last its bottom edge and no divider.
       */
      groupFirst: boolean;
      groupLast: boolean;
    }
  | {
      /** Money moved between two of the user's own accounts: not a transaction. */
      kind: 'transfer';
      key: string;
      transfer: Transfer;
      groupFirst: boolean;
      groupLast: boolean;
      /** Another transfer above it in the day's card (rows draw their own line below). */
      dividerAbove: boolean;
    };

/**
 * The transactions screen as one flat list: each day's heading, then its rows.
 *
 * Flat rather than one item per day, because `FlatList` mounts and unmounts
 * whole items. A day rendered as a single item would mount every row in it at
 * once, which is the cost the list is virtualised to avoid, and on exactly the
 * busy days that have it.
 *
 * Sorting by amount ranks the whole set, and day sections cannot survive that,
 * so the list goes flat with no headings and each row carries its own date.
 *
 * - `hasMore`: the last day on screen may continue on the next page, so its
 *   total is left off rather than shown short.
 * - `pendingDeleteId`: a row in its Undo window. It is already gone as far as
 *   the screen is concerned, so its day's total drops with it.
 * - `removedIds`: rows whose delete has been sent. They leave the list here
 *   rather than when the refresh after the delete lands, because a row that
 *   stopped being "pending" before then would grow back for the length of the
 *   request — the flash a device saw after every delete.
 */
export const buildTransactionListItems = (
  transactions: Transaction[],
  {
    sort,
    hasMore,
    pendingDeleteId,
    removedIds,
    transfers = [],
  }: {
    sort: TransactionSort;
    hasMore: boolean;
    pendingDeleteId?: string | null;
    removedIds?: ReadonlySet<string>;
    /**
     * Transfers between the user's own accounts, placed under their day after
     * that day's transactions. They never join a day's total. Only days the
     * loaded pages already reach get them, so a transfer never sits above
     * transactions that have not loaded yet. Ignored when ranking by amount.
     */
    transfers?: Transfer[];
  }
): TransactionListItem[] => {
  const shown =
    removedIds && removedIds.size > 0
      ? transactions.filter((transaction) => !removedIds.has(transaction.id))
      : transactions;
  if (isAmountSort(sort)) {
    // One card for the whole ranking: there are no days to split it by.
    return shown.map((transaction, position) => ({
      kind: 'row',
      key: `row:${transaction.id}`,
      transaction,
      position,
      groupFirst: position === 0,
      groupLast: position === shown.length - 1,
    }));
  }

  const oldestFirst = sort === 'oldest';
  const sections: { title: string; data: Transaction[]; day: number; transfers: Transfer[] }[] =
    groupTransactionsBySection(shown, oldestFirst ? 'oldest' : 'newest').map((section) => ({
      ...section,
      day: deriveSectionMeta(section.data[0]?.rawDate).timestamp,
      transfers: [],
    }));
  if (transfers.length > 0) {
    const reach =
      hasMore && sections.length > 0
        ? oldestFirst
          ? Math.max(...sections.map((section) => section.day))
          : Math.min(...sections.map((section) => section.day))
        : null;
    const entryDays = sections.length;
    for (const transfer of transfers) {
      const meta = deriveSectionMeta(transfer.date);
      if (reach !== null && (oldestFirst ? meta.timestamp > reach : meta.timestamp < reach)) continue;
      let section = sections.find((candidate) => candidate.title === meta.section);
      if (!section) {
        section = { title: meta.section, data: [], day: meta.timestamp, transfers: [] };
        sections.push(section);
      }
      section.transfers.push(transfer);
    }
    if (sections.length !== entryDays) {
      sections.sort((a, b) => (oldestFirst ? a.day - b.day : b.day - a.day));
    }
  }
  const items: TransactionListItem[] = [];
  let position = 0;
  sections.forEach((section, index) => {
    const mayContinue = hasMore && index === sections.length - 1;
    const onlyTransfers = section.data.length === 0;
    items.push({
      kind: 'day',
      key: `day:${section.title}`,
      title: section.title,
      total: mayContinue || onlyTransfers
        ? null
        : section.data.reduce(
            (sum, transaction) =>
              transaction.id === pendingDeleteId ? sum : sum + transaction.amount,
            0
          ),
      first: index === 0,
    });
    section.data.forEach((transaction, row) => {
      items.push({
        kind: 'row',
        key: `row:${transaction.id}`,
        transaction,
        position,
        groupFirst: row === 0,
        groupLast: row === section.data.length - 1 && section.transfers.length === 0,
      });
      position += 1;
    });
    section.transfers.forEach((transfer, row) => {
      items.push({
        kind: 'transfer',
        key: `transfer:${transfer.id}`,
        transfer,
        groupFirst: section.data.length === 0 && row === 0,
        groupLast: row === section.transfers.length - 1,
        dividerAbove: row > 0,
      });
    });
  });
  return items;
};

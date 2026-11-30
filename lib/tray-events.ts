import { track } from '@/lib/analytics';

/**
 * What a capture tray tells analytics (GRW-7), shared by `app/batch.tsx` and
 * `app/bills.tsx` so the two count the same way. The only label is where the
 * rows came from; never what is in them.
 */

export type TraySource = 'voice' | 'text' | 'receipt';

/** One saved total, or rows each saved as itself. */
export type TraySaveKind = 'one' | 'separate';

export const createTrayEvents = () => {
  const savedKinds = new Set<TraySaveKind>();
  /** A removed row that Undo can still bring back. */
  let removed: { key: string; source: TraySource } | null = null;

  /** The removal can no longer be undone, so it counts. */
  const keepRemoval = () => {
    if (removed) track('tray_row_removed', removed.source);
    removed = null;
  };

  return {
    keepRemoval,
    rowRemoved: (key: string, source: TraySource) => {
      // One row can be brought back at a time.
      keepRemoval();
      removed = { key, source };
    },
    /** Undo, or the row turned out to be saved after all. */
    forgetRemoval: (savedKeys?: Set<string>) => {
      if (!savedKeys || (removed && savedKeys.has(removed.key))) removed = null;
    },
    /** Once a tray for each kind, however many entries it took. */
    saved: (kind: TraySaveKind, source: TraySource) => {
      if (savedKinds.has(kind)) return;
      savedKinds.add(kind);
      track(`tray_saved_${kind}`, source);
    },
    /** Once for a press of Save in which anything failed. */
    saveFailed: (source: TraySource) => track('tray_save_failed', source),
    /** `nothingSaved`: not one entry, and no save left unconfirmed. */
    closed: (source: TraySource, nothingSaved: boolean) => {
      keepRemoval();
      if (nothingSaved) track('tray_discarded', source);
    },
  };
};

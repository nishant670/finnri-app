import type { MaterialCommunityIcons } from '@expo/vector-icons';

/**
 * Home's one "Needs you" line (cleaner screens, C4, 17 Dec 2026).
 *
 * Home used to stack a card for every prompt: autopay, the update, bank
 * texts, guest save, first week, account set-up, notifications off. Now it
 * names the top one with its one action and counts the rest; the full cards
 * live in Notifications under "Needs you" (`NeedsYouCards`).
 */
export type NeedsYouKind =
  | 'emi_due'
  | 'autopay'
  | 'sms'
  | 'first_week'
  | 'sms_offer'
  | 'guest'
  | 'update'
  | 'account'
  | 'push'
  | 'get_started';

export type NeedsYouItem = {
  /** `autopay:<occurrence id>`, `emi_due:<due id>`, or the kind for the ones there is one of. */
  key: string;
  kind: NeedsYouKind;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** "Netflix ₹649" */
  title: string;
  /**
   * The title for a screen reader when it differs from what is drawn: with
   * amounts hidden, "Netflix, amount hidden" rather than the mask.
   */
  spokenTitle?: string;
  /** "Added by autopay" */
  detail: string;
  /** "Confirm". Empty when there is nothing to tap yet (an update downloading). */
  action: string;
  /**
   * A quieter second step that puts the item away for now ("Later"), for the
   * prompts whose card had one on Home. Absent for the rest.
   */
  later?: string;
};

export type NeedsYouInput = {
  /** Friend's EMI: months to pay somebody back, due today or late. */
  emiDue?: { dueId: number; label: string; owner: string; amount: string; amountSpoken?: string; detail: string }[];
  /** Autopay charges waiting for a look, in the order the card shows them. */
  autopay?: { id: number; name: string; amount: string; amountSpoken?: string }[];
  /** Bank texts in the inbox. */
  smsCount?: number;
  /** The first-week card's title, while it shows. */
  firstWeekTitle?: string | null;
  /**
   * The first week's one offer of the bank-texts inbox (B7, R9) is still
   * open. It only shows beside the first-week item, as the card did.
   */
  smsOffer?: boolean;
  /** Entries a guest would save by signing in; null when not asked. */
  guestEntryCount?: number | null;
  update?: { title: string; phase: 'ready' | 'downloading' | 'downloaded' } | null;
  /** The account set-up notification's title. */
  accountTitle?: string | null;
  /** Notifications are off and the phone can still ask. */
  pushOff?: boolean;
  getStarted?: { done: number; total: number } | null;
};

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

const updateItem = ({ phase, title }: NonNullable<NeedsYouInput['update']>): NeedsYouItem => ({
  key: 'update',
  kind: 'update',
  icon: 'download-outline',
  title,
  detail:
    phase === 'downloaded'
      ? 'Restart to finish'
      : phase === 'downloading'
        ? 'Downloading in the background'
        : 'New features and fixes',
  action: phase === 'downloaded' ? 'Restart' : phase === 'downloading' ? '' : 'Update',
  // First in line, so it must be possible to put away. Once downloaded there
  // is nothing left to put off but a restart, as on its card.
  ...(phase === 'ready' ? { later: 'Later' } : null),
});

/**
 * Everything waiting, most pressing first: a newer Finnri, then money owed to
 * a friend today or already late (it has a date), money already written
 * (autopay), then drafts waiting to be kept, the first week (it is dated), the
 * guest's data, and set-up last.
 *
 * The update leads because the rest can wait for weeks: behind autopay, a
 * person who never confirms a charge never saw it (27 Dec 2026). While it
 * downloads there is nothing to tap, so it goes last and lets the others by.
 */
export const buildNeedsYouItems = (input: NeedsYouInput): NeedsYouItem[] => {
  const items: NeedsYouItem[] = [];
  const update = input.update ? updateItem(input.update) : null;
  const updateWaits = input.update?.phase === 'downloading';
  if (update && !updateWaits) items.push(update);
  (input.emiDue ?? []).forEach((due) =>
    items.push({
      key: `emi_due:${due.dueId}`,
      kind: 'emi_due',
      icon: 'calendar-alert',
      title: `${due.amount} to ${due.owner}`,
      ...(due.amountSpoken ? { spokenTitle: `${due.owner}’s EMI, ${due.amountSpoken}` } : null),
      // How late comes first: beside the count of the rest, the end is cut short.
      detail: `${due.detail} · ${due.label}`,
      action: 'Open',
    })
  );
  (input.autopay ?? []).forEach((charge) =>
    items.push({
      key: `autopay:${charge.id}`,
      kind: 'autopay',
      icon: 'bank-transfer',
      title: `${charge.name} ${charge.amount}`.trim(),
      ...(charge.amountSpoken && charge.amountSpoken !== charge.amount
        ? { spokenTitle: `${charge.name}, ${charge.amountSpoken}` }
        : null),
      detail: 'Added by autopay',
      action: 'Confirm',
    })
  );
  const sms = input.smsCount ?? 0;
  if (sms > 0) {
    items.push({
      key: 'sms',
      kind: 'sms',
      icon: 'message-text-outline',
      title: `${sms} bank ${plural(sms, 'text', 'texts')} to review`,
      detail: 'Nothing is saved until you keep it',
      action: 'Review',
    });
  }
  if (input.firstWeekTitle) {
    items.push({
      key: 'first_week',
      kind: 'first_week',
      icon: 'calendar-star',
      title: input.firstWeekTitle,
      detail: 'Based on what you logged',
      action: 'See',
    });
    if (input.smsOffer) {
      items.push({
        key: 'sms_offer',
        kind: 'sms_offer',
        icon: 'message-text-outline',
        title: 'Got bank texts? Paste them in',
        detail: 'Read free on your phone',
        action: 'Paste',
      });
    }
  }
  if (input.guestEntryCount != null && input.guestEntryCount > 0) {
    const count = input.guestEntryCount;
    items.push({
      key: 'guest',
      kind: 'guest',
      icon: 'cloud-upload-outline',
      title: `Save ${plural(count, 'this transaction', `these ${count} transactions`)}`,
      detail: 'Linked to this phone',
      action: 'Sign in',
    });
  }
  if (input.accountTitle) {
    items.push({
      key: 'account',
      kind: 'account',
      icon: 'wallet-plus-outline',
      title: input.accountTitle,
      detail: 'A few details are missing',
      action: 'Set up',
      later: 'Later',
    });
  }
  if (input.pushOff) {
    items.push({
      key: 'push',
      kind: 'push',
      icon: 'bell-off-outline',
      title: 'Notifications are off',
      detail: 'Get bill reminders on your phone',
      action: 'Turn on',
    });
  }
  if (input.getStarted && input.getStarted.done < input.getStarted.total) {
    items.push({
      key: 'get_started',
      kind: 'get_started',
      icon: 'flag-checkered',
      title: 'Finish setting up',
      detail: `${input.getStarted.done} of ${input.getStarted.total} done`,
      action: 'Next step',
    });
  }
  if (update && updateWaits) items.push(update);
  return items;
};

/** The line Home draws: the top item, and how many wait behind it. */
export const needsYouLine = (items: NeedsYouItem[]) => {
  const top = items[0];
  if (!top) return null;
  const more = items.length - 1;
  const moreText = more > 0 ? `${more} more ${plural(more, 'needs', 'need')} you` : '';
  return {
    top,
    more,
    /** "2 more need you"; empty when the top item is the only one. */
    moreText,
    detail: [top.detail, moreText].filter(Boolean).join(' · '),
    spoken: [top.spokenTitle ?? top.title, top.detail, moreText].filter(Boolean).join('. '),
  };
};

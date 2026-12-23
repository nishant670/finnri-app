import { API_BASE_URL } from './transactions';

export type AppNotification = {
  id: number;
  user_id: number;
  type: string;
  title: string;
  body: string;
  action_url?: string;
  read_at?: string | null;
  /** What a reminder is for, and when (P48). Absent on older servers. */
  amount?: number | string | null;
  due_date?: string | null;
  /** Set when the job behind it is done; the list clears it (P49). */
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type NotificationListResponse = {
  notifications: AppNotification[];
  unread_count: number;
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
};

const emptyNotifications: NotificationListResponse = {
  notifications: [],
  unread_count: 0,
  page: 1,
  page_size: 25,
  total: 0,
  total_pages: 0,
};

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
});

const parseNotificationPayload = (payload: unknown): NotificationListResponse => {
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  return {
    notifications: Array.isArray(record.notifications)
      ? (record.notifications as AppNotification[])
      : [],
    unread_count: Number(record.unread_count ?? 0),
    page: Number(record.page ?? 1),
    page_size: Number(record.page_size ?? 25),
    total: Number(record.total ?? 0),
    total_pages: Number(record.total_pages ?? 0),
  };
};

export const fetchNotifications = async (
  token?: string | null,
  status: 'all' | 'unread' | 'read' = 'all'
): Promise<NotificationListResponse> => {
  if (!token) {
    return emptyNotifications;
  }

  const response = await fetch(`${API_BASE_URL}/v1/notifications?status=${status}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw new Error('Unable to load notifications right now.');
  }
  return parseNotificationPayload(await response.json());
};

/**
 * `typePrefix` narrows the count to one family — `split.` being the one the
 * Splits screen asks for.
 *
 * That screen needed a way to say "something in here wants you" without
 * claiming it every time the user themselves added an expense. Its activity
 * feed records everything, so a dot driven by activity would light on the first
 * launch and never go out again. Unread notifications are only ever written
 * *about* the reader by somebody else, and they clear when read — which is the
 * signal the dot was actually reaching for.
 */
export const fetchUnreadNotificationCount = async (
  token?: string | null,
  typePrefix?: string
): Promise<number> => {
  if (!token) {
    return 0;
  }
  const query = typePrefix ? `?type_prefix=${encodeURIComponent(typePrefix)}` : '';
  const response = await fetch(`${API_BASE_URL}/v1/notifications/unread-count${query}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    return 0;
  }
  const payload = await response.json();
  return Number(payload?.unread_count ?? 0);
};

/** The prefix every split-related notification type starts with. */
export const SPLIT_NOTIFICATION_PREFIX = 'split.';

export const fetchUnreadBudgetNotificationIds = async (
  token?: string | null
): Promise<Set<number>> => {
  const payload = await fetchNotifications(token, 'unread');
  return new Set(
    payload.notifications
      .filter((notification) => notification.type.startsWith('budget.'))
      .map((notification) => notification.id)
  );
};

export const fetchNewUnreadBudgetNotification = async (
  token: string,
  previousIds: Set<number>
): Promise<AppNotification | null> => {
  const payload = await fetchNotifications(token, 'unread');
  const fresh = payload.notifications.filter(
    (notification) => notification.type.startsWith('budget.') && !previousIds.has(notification.id)
  );
  // One save can move two budgets (the category's and all spending): the one
  // that is spent is the one to hear about.
  return fresh.find((notification) => notification.type === BUDGET_EXCEEDED_TYPE) ?? fresh[0] ?? null;
};

export const BUDGET_EXCEEDED_TYPE = 'budget.exceeded';

/** "₹6,125" or "₹1,24,500.50" as a number. */
const rupees = (text: string) => Number(text.replace(/[₹,\s]/g, ''));

/**
 * "Food & Drinks budget: 88% used", from the server's own sentence (`budgetAlertCopy`
 * in the API): "Food & Drinks spending has reached ₹6,125 of your ₹7,000
 * monthly budget for December 2026." A percent rather than the amounts, so
 * stealth mode has nothing to hide. A sentence it can't read falls back to
 * plain words.
 */
export const budgetNearingLine = (notification: Pick<AppNotification, 'body'>): string => {
  const match = notification.body.match(/^(.+?) has reached (₹[\d,.]+) of your (₹[\d,.]+) monthly budget/);
  const spent = match ? rupees(match[2]) : NaN;
  const limit = match ? rupees(match[3]) : NaN;
  if (!match || !(spent >= 0) || !(limit > 0)) return 'You’re close to a budget limit';
  // Rounded down: 99.6% used is not yet all of it.
  const percent = Math.floor((spent / limit) * 100);
  return `${match[1].replace(/ spending$/i, '')} budget: ${percent}% used`;
};

/**
 * The stop for a spent budget. Nearing one is a line on the Saved toast, not a
 * dialog (`budgetNearingLine`).
 */
export const budgetAlertDialog = (notification: Pick<AppNotification, 'title' | 'body'>) => ({
  title: notification.title,
  message: notification.body,
  confirmLabel: 'View Budgets',
  cancelLabel: 'Later',
  tone: 'danger' as const,
});

export const markNotificationRead = async (token: string, id: number) => {
  const response = await fetch(`${API_BASE_URL}/v1/notifications/${id}/read`, {
    method: 'PATCH',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw new Error('Unable to mark notification as read.');
  }
  return (await response.json()) as AppNotification;
};

/**
 * `typePrefix` narrows what gets cleared, so one screen can mark its own
 * notifications seen without dismissing an unrelated budget alert the user has
 * never opened.
 */
export const markAllNotificationsRead = async (token: string, typePrefix?: string) => {
  const query = typePrefix ? `?type_prefix=${encodeURIComponent(typePrefix)}` : '';
  const response = await fetch(`${API_BASE_URL}/v1/notifications/read-all${query}`, {
    method: 'PATCH',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw new Error('Unable to mark notifications as read.');
  }
};

/**
 * The account a notification opens, from `/accounts/<id>`. A query string is
 * allowed: the annual-fee reminder carries its renewal year
 * (`?fee_year=2027`), which is how the server sends it once a year.
 */
export const accountIdFromActionURL = (actionURL?: string | null): string | null =>
  actionURL?.match(/^\/accounts\/(\d+)(?:\?.*)?$/)?.[1] ?? null;

/**
 * A finished recurring schedule ("Loan paid off") links to `/recurring/<id>`,
 * which opens the Recurring tab.
 */
export const isRecurringActionURL = (actionURL?: string | null): boolean =>
  /^\/recurring(\/\d+)?$/.test(actionURL ?? '');

/**
 * A pass gifted from the admin panel links to `/billing`, the screen that
 * shows the pass and its dates. Tapping the push opens it too.
 */
export const isBillingActionURL = (actionURL?: string | null): boolean => actionURL === '/billing';

/** Clears one notification for good (P49: swipe to clear, Updates' Clear). */
export const deleteNotification = async (token: string, id: number) => {
  const response = await fetch(`${API_BASE_URL}/v1/notifications/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error('Unable to clear that notification.');
  }
};

/** The subscription a reminder is about, from `/recurring/:id` (P47). */
export const recurringIdFromActionURL = (actionURL?: string | null): number | null => {
  const match = actionURL?.match(/^\/recurring\/(\d+)$/);
  return match ? Number(match[1]) : null;
};

/**
 * A reminder for recurring income rather than a payment. The reminder does not
 * carry its item's kind, so this reads the server's income titles — "Salary
 * expected" and "Salary not marked received" (`subscriptionReminderCopy`,
 * pinned by its Go test). It only picks the button's words: the sheet the
 * button opens reads the item itself.
 */
export const isIncomeReminder = (notification: { type?: string; title?: string | null }) =>
  (notification.type === 'subscription.due' || notification.type === 'subscription.overdue') &&
  /\s(expected|not marked received)$/.test(notification.title?.trim() ?? '');

/** The settle-up a "says they paid you" notification is about (P47). */
export const settlementIdFromActionURL = (actionURL?: string | null): number | null => {
  const match = actionURL?.match(/^\/split\/settlements\/(\d+)$/);
  return match ? Number(match[1]) : null;
};

/**
 * What "Not mine" needs from a `split.settlement.received` notice: the
 * settlement (from its `/split/settlements/:id` link), who recorded it (its
 * title, "Biwi recorded your payment[ in Flat]") and how much (the `amount`
 * field when the server sends one, else the first ₹ figure in the body).
 * Null when there is no settlement to point at.
 */
export const settlementReceivedDetails = (
  notification: Pick<AppNotification, 'type' | 'action_url' | 'title' | 'body' | 'amount'>
): { settlementId: number; authorName: string | null; amount: number | null } | null => {
  if (notification.type !== 'split.settlement.received') return null;
  const settlementId = settlementIdFromActionURL(notification.action_url);
  if (!settlementId) return null;
  const authorName =
    notification.title?.trim().match(/^(.+?) recorded your payment(?: in .+)?$/)?.[1]?.trim() || null;
  let amount = notification.amount == null ? NaN : Number(notification.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    const figure = notification.body?.match(/₹\s?([\d,]+(?:\.\d+)?)/)?.[1];
    amount = figure ? Number(figure.replace(/,/g, '')) : NaN;
  }
  return {
    settlementId,
    authorName,
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
  };
};

import { redirectSystemPath } from '@/app/+native-intent';
import { useLaunchHandoff } from '@/lib/launch-handoff';
import { buildNotificationSections, needsYou } from '@/lib/notification-jobs';
import {
  emiActionTarget,
  emiDestination,
  notificationDestination,
  notificationKind,
} from '@/lib/notification-kinds';
import type { AppNotification } from '@/lib/notifications';
import { markAppOpen, markPushTapRead } from '@/lib/push-tap';

jest.mock('expo-notifications', () => ({}));

/**
 * Friend's EMI notifications: the nine `split.emi.*` types, where each one
 * opens, which of them wait on the reader, and a push tap counting as reading.
 */

const EMI_TYPES = [
  'split.emi.request',
  'split.emi.accepted',
  'split.emi.declined',
  'split.emi.due_soon',
  'split.emi.due',
  'split.emi.overdue',
  'split.emi.nudge_suggested',
  'split.emi.stopped',
  'split.emi.changed',
];

const note = (over: Partial<AppNotification>): AppNotification =>
  ({
    id: 1,
    type: 'split.emi.due',
    title: 'EMI 2 of 6 is due',
    body: '',
    action_url: '/split/emi-requests/9/dues/102',
    created_at: '2027-02-05T04:00:00Z',
    read_at: null,
    ...over,
  }) as AppNotification;

describe('EMI notification kinds', () => {
  it('gives every type its own tile and a next step', () => {
    for (const type of EMI_TYPES) {
      const kind = notificationKind(type);
      expect(kind.icon).not.toBe('bell-outline');
      expect(kind.action).toBeTruthy();
    }
  });

  it('reads late in red and the nudge as WhatsApp', () => {
    expect(notificationKind('split.emi.overdue').icon).toBe('calendar-alert');
    expect(notificationKind('split.emi.nudge_suggested')).toEqual(
      expect.objectContaining({ icon: 'whatsapp', action: 'Nudge on WhatsApp' })
    );
  });
});

describe('where an EMI link opens', () => {
  it('reads the friend’s and the owner’s links, with or without a month', () => {
    expect(emiActionTarget('/split/emi-requests/9')).toEqual({ side: 'payer', id: '9' });
    expect(emiActionTarget('/split/emi-requests/9/dues/102')).toEqual({ side: 'payer', id: '9', dueId: '102' });
    expect(emiActionTarget('/emi-plans/7')).toEqual({ side: 'owner', id: '7' });
    expect(emiActionTarget('/emi-plans/7/dues/102/')).toEqual({ side: 'owner', id: '7', dueId: '102' });
    expect(emiActionTarget('finnri://split/emi-requests/9?from=push')).toEqual({ side: 'payer', id: '9' });
  });

  it('ignores every other link', () => {
    expect(emiActionTarget('/split/groups/31')).toBeNull();
    expect(emiActionTarget('/emi-plans/abc')).toBeNull();
    expect(emiActionTarget('/notifications')).toBeNull();
    expect(emiActionTarget(undefined)).toBeNull();
    expect(emiActionTarget(null)).toBeNull();
  });

  it('opens the friend’s EMI screen with the month picked out', () => {
    expect(notificationDestination(note({}))).toEqual({
      pathname: '/split/emi-requests/[id]',
      params: { id: '9', due: '102' },
    });
    expect(
      notificationDestination(note({ type: 'split.emi.request', action_url: '/split/emi-requests/9' }))
    ).toEqual({ pathname: '/split/emi-requests/[id]', params: { id: '9' } });
  });

  it('opens the owner’s plan for their side of it', () => {
    expect(
      notificationDestination(note({ type: 'split.emi.nudge_suggested', action_url: '/emi-plans/7/dues/102' }))
    ).toEqual({ pathname: '/emi-plans/[id]', params: { id: '7', due: '102' } });
    expect(emiDestination({ side: 'owner', id: '7' })).toEqual({
      pathname: '/emi-plans/[id]',
      params: { id: '7' },
    });
  });

  it('falls back to Splits or nowhere when the plan is gone', () => {
    expect(notificationDestination(note({ type: 'split.emi.stopped', action_url: '/split/groups/31' }))).toBe(
      '/(tabs)/split'
    );
    expect(notificationDestination(note({ type: 'split.emi.stopped', action_url: '/notifications' }))).toBeNull();
  });
});

describe('a deep link to one month', () => {
  // Past the splash and any PIN screen: a link arriving before that is held, not routed.
  beforeEach(() => useLaunchHandoff.setState({ settled: true }));

  it('turns the month into a parameter of the EMI’s screen', () => {
    expect(redirectSystemPath({ path: '/split/emi-requests/9/dues/102', initial: false })).toBe(
      '/split/emi-requests/9?due=102'
    );
    expect(redirectSystemPath({ path: 'finnri://emi-plans/7/dues/102/', initial: false })).toBe(
      'finnri://emi-plans/7?due=102'
    );
    expect(
      redirectSystemPath({ path: 'https://finnri.app/split/emi-requests/9/dues/102?utm=x', initial: false })
    ).toBe('https://finnri.app/split/emi-requests/9?due=102');
  });

  it('holds the month when the link starts the app, rewritten the same way', () => {
    expect(redirectSystemPath({ path: '/split/emi-requests/9/dues/102', initial: true })).toBe('/');
    const open = jest.fn();
    markAppOpen(open);
    expect(open).toHaveBeenCalledWith('/split/emi-requests/9?due=102');
  });

  it('leaves every other link as it was', () => {
    expect(redirectSystemPath({ path: '/split/emi-requests/9', initial: false })).toBe('/split/emi-requests/9');
    expect(redirectSystemPath({ path: 'finnri://invite/split/abc', initial: false })).toBe(
      'finnri://invite/split/abc'
    );
    expect(redirectSystemPath({ path: 'finnri://oauth2redirect?code=1', initial: true })).toBeNull();
  });
});

describe('what waits on the reader', () => {
  it('counts a request and each due stage, and nothing the owner is only told', () => {
    const waits = (type: string) => needsYou(note({ type }));
    expect(['split.emi.request', 'split.emi.due_soon', 'split.emi.due', 'split.emi.overdue'].every(waits)).toBe(
      true
    );
    expect(
      [
        'split.emi.accepted',
        'split.emi.declined',
        'split.emi.nudge_suggested',
        'split.emi.stopped',
        'split.emi.changed',
      ].some(waits)
    ).toBe(false);
  });

  it('shows one month’s three reminders as one job', () => {
    const month = '/split/emi-requests/9/dues/102';
    const sections = buildNotificationSections([
      note({ id: 3, type: 'split.emi.overdue', action_url: month, created_at: '2027-02-08T04:00:00Z' }),
      note({ id: 2, type: 'split.emi.due', action_url: month, created_at: '2027-02-05T04:00:00Z' }),
      note({ id: 1, type: 'split.emi.due_soon', action_url: month, created_at: '2027-02-02T04:00:00Z' }),
      note({
        id: 4,
        type: 'split.emi.due',
        action_url: '/split/emi-requests/9/dues/103',
        created_at: '2027-02-05T04:00:00Z',
      }),
    ]);
    const rows = JSON.stringify(sections);
    // The newest stage speaks for the month; the two older ones fold into it.
    expect(rows).toContain('"id":3');
    expect(rows).toContain('"id":4');
    expect((rows.match(/"type":"split\.emi\.due_soon"/g) ?? []).length).toBeLessThanOrEqual(1);
  });
});

describe('a push tap marks the notification read', () => {
  const data = { type: 'split.emi.due', action_url: '/split/emi-requests/9/dues/102' };
  const deps = () => ({
    fetchUnread: jest.fn().mockResolvedValue({
      notifications: [
        note({ id: 1, type: 'split.emi.due_soon' }),
        note({ id: 2 }),
        note({ id: 3 }),
        note({ id: 4, action_url: '/split/emi-requests/9/dues/103' }),
        note({ id: 5, type: 'split.settlement.recorded', action_url: '/split/settlements/8' }),
      ],
    }),
    markRead: jest.fn().mockResolvedValue(undefined),
  });

  it('marks the rows with the same type and link, and only those', async () => {
    const d = deps();
    expect(await markPushTapRead('token', data, d)).toBe(2);
    expect(d.fetchUnread).toHaveBeenCalledWith('token');
    expect(d.markRead.mock.calls).toEqual([
      ['token', 2],
      ['token', 3],
    ]);
  });

  it('marks the push’s own notification first, even when the list cannot be read', async () => {
    const d = deps();
    expect(await markPushTapRead('token', { ...data, notification_id: 9 }, d)).toBe(3);
    expect(d.markRead.mock.calls).toEqual([
      ['token', 9],
      ['token', 2],
      ['token', 3],
    ]);

    const offline = { ...deps(), fetchUnread: jest.fn().mockRejectedValue(new Error('offline')) };
    await markPushTapRead('token', { ...data, notification_id: 9 }, offline).catch(() => undefined);
    expect(offline.markRead).toHaveBeenCalledWith('token', 9);
  });

  it('marks its own notification once when it is also in the list', async () => {
    const d = deps();
    expect(await markPushTapRead('token', { ...data, notification_id: 2 }, d)).toBe(2);
    expect(d.markRead).toHaveBeenCalledTimes(2);
  });

  it('does nothing for a push that is not about a friend’s EMI', async () => {
    const d = deps();
    expect(
      await markPushTapRead('token', { type: 'card_statement.due_today', action_url: '/accounts/3' }, d)
    ).toBe(0);
    expect(d.fetchUnread).not.toHaveBeenCalled();
  });

  it('does nothing signed out, or for a push with no link or no data', async () => {
    const d = deps();
    expect(await markPushTapRead(null, data, d)).toBe(0);
    expect(await markPushTapRead('token', { type: 'split.emi.due' }, d)).toBe(0);
    expect(await markPushTapRead('token', undefined, d)).toBe(0);
    expect(await markPushTapRead('token', 'split.emi.due', d)).toBe(0);
    expect(d.fetchUnread).not.toHaveBeenCalled();
  });
});

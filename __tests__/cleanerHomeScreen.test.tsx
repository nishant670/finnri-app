/**
 * Cleaner screens, step 1: Home as a whole screen (review fixes, 23 Dec).
 * Typed text is always read on Home, and an answer goes to Ask Finnri; the
 * Needs-you line's steps; what Home re-reads when it comes back into focus.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { isAccountSetupNudgeSnoozed } from '@/lib/account-setup-nudge';
import { decideUpdate, NO_PLAY_UPDATE, useAppUpdateStore } from '@/lib/app-update';
import { takeAskHandoff } from '@/lib/ask-handoff';
import { dismissGetStarted } from '@/lib/get-started';
import type { AppNotification } from '@/lib/notifications';
import type { LedgerAnswer } from '@/lib/parse';

const mockPush = jest.fn();
const mockNavigate = jest.fn();
const mockRouter = {
  push: mockPush,
  navigate: mockNavigate,
  replace: jest.fn(),
  back: jest.fn(),
  setParams: jest.fn(),
};
let mockParams: Record<string, string> = {};
// Home re-reads on focus; a test "comes back" by bumping this and re-rendering.
let mockFocusCount = 0;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    useScrollToTop: () => undefined,
    useFocusEffect: (effect: () => void | (() => void)) => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(effect, [effect, mockFocusCount]);
    },
  };
});

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(async () => undefined),
  useAudioRecorder: () => ({
    prepareToRecordAsync: jest.fn(),
    record: jest.fn(),
    stop: jest.fn(),
    uri: null,
  }),
  useAudioRecorderState: () => ({ isRecording: false, durationMillis: 0 }),
}));
jest.mock('expo-notifications', () => ({}));

const mockParse = jest.fn();
jest.mock('@/lib/parse', () => ({
  ...jest.requireActual('@/lib/parse'),
  parseEntryDraft: (...args: unknown[]) => mockParse(...args),
}));

const mockFetchNotifications = jest.fn();
const mockMarkRead = jest.fn().mockResolvedValue({});
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  fetchNotifications: (...args: unknown[]) => mockFetchNotifications(...args),
  fetchUnreadNotificationCount: jest.fn(async () => 0),
  markNotificationRead: (...args: unknown[]) => mockMarkRead(...args),
}));

const mockLoadPage = jest.fn();
jest.mock('@/lib/transactions', () => ({
  ...jest.requireActual('@/lib/transactions'),
  loadTransactionPage: (...args: unknown[]) => mockLoadPage(...args),
}));
const mockFirstWeek = jest.fn();
jest.mock('@/lib/first-week', () => ({
  ...jest.requireActual('@/lib/first-week'),
  fetchFirstWeek: (...args: unknown[]) => mockFirstWeek(...args),
}));

const mockEMIRequests = jest.fn();
jest.mock('@/lib/emi-payer', () => ({
  ...jest.requireActual('@/lib/emi-payer'),
  fetchEMIRequests: (...args: unknown[]) => mockEMIRequests(...args),
}));

// The month card's read is not what these tests are about.
jest.mock('@/lib/insights', () => ({
  ...jest.requireActual('@/lib/insights'),
  fetchDashboard: jest.fn(async () => {
    throw new Error('offline');
  }),
}));

// eslint-disable-next-line import/first
import HomeScreenRoute from '@/app/(tabs)/index';
// eslint-disable-next-line import/first
import { NeedsYouCards } from '@/components/notifications/NeedsYouCards';

const HomeScreen = () => (
  <AppDialogProvider>
    <HomeScreenRoute />
  </AppDialogProvider>
);

const Cards = ({ onCount = jest.fn() }: { onCount?: (count: number) => void }) => (
  <AppDialogProvider>
    <NeedsYouCards
      onCount={onCount}
      onAutopayIds={jest.fn()}
      onSeeAllAutopay={jest.fn()}
      onChanged={jest.fn()}
    />
  </AppDialogProvider>
);

const originalFetch = global.fetch;
beforeEach(async () => {
  mockParams = {};
  mockFocusCount = 0;
  mockPush.mockClear();
  mockNavigate.mockClear();
  mockParse.mockReset();
  mockFetchNotifications.mockReset().mockResolvedValue({ notifications: [], unread_count: 0 });
  mockMarkRead.mockClear();
  mockLoadPage.mockReset().mockResolvedValue({ transactions: [], categoryCounts: {}, total: 0 });
  mockFirstWeek.mockReset().mockRejectedValue(new Error('offline'));
  mockEMIRequests.mockReset().mockResolvedValue([]);
  await AsyncStorage.clear();
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => [],
    text: async () => '[]',
    headers: { get: () => null },
  })) as unknown as typeof fetch;
  await act(() =>
    useAuthStore.setState({
      token: 'test-token',
      user: { id: 1, name: 'Asha', is_guest: false } as never,
    })
  );
});
afterEach(async () => {
  global.fetch = originalFetch;
  takeAskHandoff();
  await act(() => useAuthStore.setState({ token: null, user: null }));
});

/** Home comes back into focus (back from another screen). */
const refocus = async () => {
  mockFocusCount += 1;
  await act(async () => {
    screen.rerender(<HomeScreen />);
  });
};

const typeOnHome = async (text: string) => {
  await waitFor(() => expect(screen.getByText('Type instead')).toBeTruthy());
  await act(async () => {
    fireEvent.press(screen.getByText('Type instead'));
  });
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText('Type what you spent or earned'), text);
  });
  await act(async () => {
    fireEvent.press(screen.getByLabelText('Parse typed expense'));
  });
};

const answer = {
  status: 'answered',
  metric: 'spend_total',
  amount: 1850,
  currency: 'INR',
  transaction_count: 4,
  subject: 'fuel',
  period: { start: '2026-12-01', end: '2026-12-23', label: 'this month' },
} as unknown as LedgerAnswer;

describe('typed text on Home', () => {
  it('is read on Home even when it ends in a question mark, so an entry can be saved', async () => {
    // Still reading: the sheet is up, waiting for the draft.
    mockParse.mockReturnValue(new Promise(() => undefined));
    await render(<HomeScreen />);
    await typeOnHome('Paid 200 to Ramesh?');
    expect(mockParse).toHaveBeenCalledTimes(1);
    expect(mockParse.mock.calls[0][0]).toMatchObject({ hintText: 'Paid 200 to Ramesh?' });
    expect(mockPush).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/ask' }));
    await waitFor(() => expect(screen.getByTestId('sheet-drag-handle')).toBeTruthy());
  });

  it('hands an answer to Ask Finnri, ready, so it is not asked again there', async () => {
    mockParse.mockResolvedValue({
      stage: 'answer',
      intent: 'question',
      source_text: 'How much on fuel this month?',
      answer,
    });
    await render(<HomeScreen />);
    await typeOnHome('How much on fuel this month?');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/ask'));
    expect(mockParse).toHaveBeenCalledTimes(1);
    expect(takeAskHandoff()).toEqual({ question: 'How much on fuel this month?', answer });
  });
});

const nudge = (overrides: Partial<AppNotification> = {}): AppNotification => ({
  id: 7,
  user_id: 1,
  type: 'account.needs_setup',
  title: 'Finish setting up SBI Account',
  body: 'Add the missing account details.',
  action_url: '/accounts/4',
  read_at: null,
  created_at: '2026-12-20T08:00:00Z',
  updated_at: '2026-12-20T08:00:00Z',
  ...overrides,
});

describe('account set-up on the Needs-you line', () => {
  it('appears when Home comes back, not only on a cold start', async () => {
    await render(<HomeScreen />);
    await waitFor(() => expect(mockFetchNotifications).toHaveBeenCalled());
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();

    mockFetchNotifications.mockResolvedValue({ notifications: [nudge()], unread_count: 1 });
    await refocus();
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());
  });

  it('"Set up" marks it read and opens the account', async () => {
    mockFetchNotifications.mockResolvedValue({ notifications: [nudge()], unread_count: 1 });
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Set up: Finish setting up SBI Account'));
    });
    expect(mockMarkRead).toHaveBeenCalledWith('test-token', 7);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/accounts/[id]', params: { id: '4' } });
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();
  });

  it('"Later" puts it away for a few days, and it stays away on the next visit', async () => {
    mockFetchNotifications.mockResolvedValue({ notifications: [nudge()], unread_count: 1 });
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Later: Finish setting up SBI Account'));
    });
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();
    await waitFor(async () => expect(await isAccountSetupNudgeSnoozed()).toBe(true));
    // Not marked read: it is still waiting in Notifications.
    expect(mockMarkRead).not.toHaveBeenCalled();

    await refocus();
    await act(async () => undefined);
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();
  });
});

describe('Account set-up "Later" during a refresh', () => {
  it('a read still in flight when Later is tapped does not bring the line back', async () => {
    mockFetchNotifications.mockResolvedValue({ notifications: [nudge()], unread_count: 1 });
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());

    // Home comes back into focus and starts a read that has not answered yet.
    let answer: (value: unknown) => void = () => undefined;
    mockFetchNotifications.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await refocus();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Later: Finish setting up SBI Account'));
    });
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();

    await act(async () => {
      answer({ notifications: [nudge()], unread_count: 1 });
    });
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();
  });
});

describe('a friend’s EMI on the Needs-you line', () => {
  const emi = (state: string) => ({
    id: 9,
    title: 'Phone',
    owner_name: 'Nishant Munjal',
    status: 'accepted',
    reminders_muted: false,
    dues: [
      { id: 101, seq: 2, label: 'EMI 2 of 6', pay_by: '2026-12-23', amount: 5000, paid_amount: 0, pending_amount: 0, billed: true, state },
    ],
  });

  it('shows a month due today, opens it, and leaves once it is marked paid', async () => {
    mockEMIRequests.mockResolvedValue([emi('due')]);
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('₹5,000 to Nishant')).toBeTruthy());
    expect(screen.getByText('Due today · EMI 2 of 6')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open: ₹5,000 to Nishant'));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/split/emi-requests/[id]',
      params: { id: '9', due: '101' },
    });

    mockEMIRequests.mockResolvedValue([emi('claimed')]);
    await refocus();
    await waitFor(() => expect(screen.queryByText('₹5,000 to Nishant')).toBeNull());
  });

  it('hides the amount when amounts are hidden', async () => {
    await act(() =>
      useAuthStore.setState({
        user: { id: 1, name: 'Asha', is_guest: false, stealth_mode: true } as never,
      })
    );
    mockEMIRequests.mockResolvedValue([emi('due')]);
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('₹•••• to Nishant')).toBeTruthy());
    expect(screen.getByLabelText('Open: Nishant’s EMI, amount hidden')).toBeTruthy();
    expect(screen.queryByText(/5,000/)).toBeNull();
  });
});

describe('an update on the Needs-you line', () => {
  const release = {
    versionCode: 24,
    versionName: '1.12',
    month: '2027-01',
    headline: 'New features.',
    items: [],
  };
  beforeEach(async () => {
    mockFetchNotifications.mockResolvedValue({ notifications: [nudge()], unread_count: 1 });
    await act(() =>
      useAppUpdateStore.setState({
        offer: { kind: 'card', versionCode: 24, release },
        download: { phase: 'idle' },
      })
    );
  });
  afterEach(() =>
    act(() => useAppUpdateStore.setState({ offer: { kind: 'none' }, download: { phase: 'idle' } }))
  );

  it('comes first; "Later" hides it for three days and brings the next item forward', async () => {
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Finnri 1.12 is ready')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('home-needs-you-more')).toBeTruthy());
    expect(screen.queryByText('Finish setting up SBI Account')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Later: Finnri 1.12 is ready'));
    });
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());

    // What was remembered holds for this version for now, and not for a newer one.
    const dismissed = JSON.parse((await AsyncStorage.getItem('finnri_update_card_dismissed')) ?? 'null');
    const offered = (versionCode: number, now: number) =>
      decideUpdate({
        build: 23,
        play: { ...NO_PLAY_UPDATE, available: true, availableVersionCode: versionCode },
        pending: { releases: [], latestVersionCode: 0, minSupportedVersionCode: 0 },
        dismissed,
        apiOnly: false,
        now,
      }).kind;
    expect(offered(24, Date.now())).toBe('none');
    expect(offered(25, Date.now())).toBe('card');
    expect(offered(24, Date.now() + 4 * 24 * 60 * 60 * 1000)).toBe('card');
  });

  it('makes way while it downloads, and comes back to be restarted', async () => {
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Finnri 1.12 is ready')).toBeTruthy());
    await act(() => useAppUpdateStore.setState({ download: { phase: 'downloading', progress: 0.4 } }));
    await waitFor(() => expect(screen.getByText('Finish setting up SBI Account')).toBeTruthy());
    await act(() => useAppUpdateStore.setState({ download: { phase: 'downloaded' } }));
    expect(screen.getByLabelText('Restart: Finnri 1.12 is downloaded')).toBeTruthy();
  });

  it('is the first card in Notifications too', async () => {
    mockFirstWeek.mockResolvedValue({
      active: true,
      day: 1,
      step: 'day1',
      entries: 1,
      target: 3,
      leak: null,
      recap: null,
      off: false,
    });
    mockLoadPage.mockResolvedValue({ transactions: [], categoryCounts: {}, total: 1 });
    await render(<Cards />);
    await waitFor(() => expect(screen.getByTestId('get-started-toggle')).toBeTruthy());
    const [first] = screen.getByTestId('needs-you-cards').children;
    expect(first).toMatchObject({ props: { testID: 'update-card' } });
  });
});

describe('Get started', () => {
  it('leaves Home when it was closed in Notifications', async () => {
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Add your accounts')).toBeTruthy());

    await dismissGetStarted();
    await refocus();
    await waitFor(() => expect(screen.queryByText('Add your accounts')).toBeNull());
  });
});

describe('"Log 3 entries" from Notifications', () => {
  const day1 = {
    active: true,
    day: 1,
    step: 'day1',
    entries: 1,
    target: 3,
    leak: null,
    recap: null,
    off: false,
  };

  it('opens Home with its add form', async () => {
    mockFirstWeek.mockResolvedValue(day1);
    mockLoadPage.mockResolvedValue({ transactions: [], categoryCounts: {}, total: 1 });
    await render(<Cards />);
    await waitFor(() => expect(screen.getByTestId('get-started-toggle')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('get-started-toggle'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Log 3 entries (1/3)'));
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(tabs)',
      params: { compose: 'manual', composeKey: expect.any(String) },
    });
  });

  it('Home opens the add form for compose=manual', async () => {
    mockParams = { compose: 'manual', composeKey: 'k1' };
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByTestId('sheet-drag-handle')).toBeTruthy());
  });

  it('Home leaves the add form shut without it', async () => {
    await render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText('Type instead')).toBeTruthy());
    expect(screen.queryByTestId('sheet-drag-handle')).toBeNull();
  });
});

describe('the Needs you count in Notifications', () => {
  it('is not reported until the cards have read what they show', async () => {
    let finishFirstWeek: (value: unknown) => void = () => undefined;
    mockFirstWeek.mockReturnValue(new Promise((resolve) => (finishFirstWeek = resolve)));
    const onCount = jest.fn();
    await render(<Cards onCount={onCount} />);
    await act(async () => undefined);
    expect(onCount).not.toHaveBeenCalled();
    await act(async () => finishFirstWeek(null));
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(0));
  });
});

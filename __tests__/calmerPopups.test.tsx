/**
 * Calmer pop-ups (cleaner screens, step 2; owner, 17 and 23 Dec 2026): one a
 * session, What's new behind the bell, a nearing budget as a line.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import { PlansOfferSheet } from '@/components/billing/PlansOfferSheet';
import { HomeHeader } from '@/components/home/HomeHeader';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { AppToastHost } from '@/components/ui/AppToastHost';
import { WhatsNewRow } from '@/components/whats-new/WhatsNewRow';
import { useBudgetAlert } from '@/hooks/use-budget-alert';
import { usePlansPrompt } from '@/hooks/use-plans-prompt';
import { useWhatsNewAnnouncement } from '@/hooks/use-whats-new-announcement';
import { markNotesSeen, useAppUpdateStore } from '@/lib/app-update';
import { useAppToast } from '@/lib/app-toast';
import * as billing from '@/lib/billing';
import * as notifications from '@/lib/notifications';
import {
  claimSessionPopup,
  hasSessionInterruption,
  isSessionPopupClaimed,
  noteSessionQuestion,
  resetSessionPopups,
} from '@/lib/session-popups';
import { BUNDLED_RELEASES } from '@/lib/whats-new/releases';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('expo-application', () => ({ nativeBuildVersion: '22', applicationId: 'com.finnri.app' }));

const NEWEST = BUNDLED_RELEASES.find((release) => release.versionCode === 22)!;

const appStateListeners = (AppState.addEventListener as jest.Mock).mock?.calls.map(([, listener]) => listener) ?? [];

beforeEach(async () => {
  jest.restoreAllMocks();
  mockPush.mockClear();
  await AsyncStorage.clear();
  resetSessionPopups();
  useAppToast.setState({ toast: null });
  useAppUpdateStore.setState({ entered: true });
  delete NEWEST.big;
});

describe('one pop-up a session', () => {
  it('goes to whoever asks first', () => {
    expect(claimSessionPopup('invite')).toBe(true);
    expect(claimSessionPopup('whats_new')).toBe(false);
    expect(claimSessionPopup('invite')).toBe(false);
  });

  it('a question about a save uses up nobody’s turn, but counts as an interruption', () => {
    noteSessionQuestion();
    expect(hasSessionInterruption()).toBe(true);
    expect(isSessionPopupClaimed()).toBe(false);
    expect(claimSessionPopup('gift')).toBe(true);
  });

  it('starts again after an hour away, not after a trip to the camera', () => {
    expect(appStateListeners.length).toBeGreaterThan(0);
    const change = (state: string) => appStateListeners.forEach((listener) => listener(state));
    const clock = jest.spyOn(Date, 'now');
    claimSessionPopup('gift');
    clock.mockReturnValue(0);
    change('background');
    clock.mockReturnValue(59 * 60 * 1000);
    change('active');
    expect(isSessionPopupClaimed()).toBe(true);
    clock.mockReturnValue(0);
    change('background');
    clock.mockReturnValue(60 * 60 * 1000);
    change('active');
    expect(isSessionPopupClaimed()).toBe(false);
  });
});

describe('What’s new after an update', () => {
  const setup = () => renderHook(() => useWhatsNewAnnouncement({ canInterrupt: () => true }));

  it('lights the bell and opens nothing', async () => {
    await markNotesSeen(21);
    const hook = await setup();
    await act(async () => hook.result.current.check());
    expect(hook.result.current.release).toBeNull();
    expect(hook.result.current.notesWaiting).toBe(true);
    expect(isSessionPopupClaimed()).toBe(false);
  });

  it('opens the sheet for a big release, once', async () => {
    NEWEST.big = true;
    await markNotesSeen(21);
    const hook = await setup();
    await act(async () => hook.result.current.check());
    expect(hook.result.current.release?.versionCode).toBe(22);

    await act(async () => hook.result.current.close());
    expect(hook.result.current.notesWaiting).toBe(false);
    await act(async () => hook.result.current.check());
    expect(hook.result.current.release).toBeNull();
    expect(hook.result.current.notesWaiting).toBe(false);
  });

  it('leaves the dot in its place when something else had the session', async () => {
    NEWEST.big = true;
    await markNotesSeen(21);
    claimSessionPopup('invite');
    const hook = await setup();
    await act(async () => hook.result.current.check());
    expect(hook.result.current.release).toBeNull();
    expect(hook.result.current.notesWaiting).toBe(true);
  });

  it('says nothing once this build’s notes are seen', async () => {
    await markNotesSeen(22);
    const hook = await setup();
    await act(async () => hook.result.current.check());
    expect(hook.result.current.notesWaiting).toBe(false);
  });

  it('the row behind the bell puts the dot out, and stays until opened', async () => {
    await markNotesSeen(21);
    const first = await render(<WhatsNewRow />);
    await first.findByText('What’s new in Finnri 1.10');
    await first.unmount();
    const hook = await setup();
    await act(async () => hook.result.current.check());
    expect(hook.result.current.notesWaiting).toBe(false);

    const again = await render(<WhatsNewRow />);
    await fireEvent.press(await again.findByTestId('whats-new-row'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/whats-new', params: { version: '22' } });
    await again.unmount();
    const after = await render(<WhatsNewRow />);
    await act(async () => undefined);
    expect(after.queryByTestId('whats-new-row')).toBeNull();
  });

  it('the row can be closed without opening it', async () => {
    await markNotesSeen(21);
    const onShown = jest.fn();
    await render(<WhatsNewRow onShown={onShown} />);
    await fireEvent.press(await screen.findByTestId('whats-new-row-close'));
    expect(screen.queryByTestId('whats-new-row')).toBeNull();
    expect(onShown).toHaveBeenLastCalledWith(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('the bell', () => {
  it('shows a dot for news, and the count instead when there is one', async () => {
    const view = await render(<HomeHeader hasNews />);
    expect(view.getByTestId('home-bell-dot')).toBeTruthy();
    expect(view.getByLabelText('Notifications, what’s new in Finnri')).toBeTruthy();
    await view.rerender(<HomeHeader hasNews unreadCount={2} />);
    expect(view.queryByTestId('home-bell-dot')).toBeNull();
    expect(view.getByLabelText('Notifications, 2 unread')).toBeTruthy();
  });
});

describe('a budget after a save', () => {
  const alert = (type: string, body: string, id = 1) =>
    ({ id, type, title: 'Budget exceeded', body }) as notifications.AppNotification;
  const near = alert(
    'budget.warning',
    'Food spending has reached ₹900 of your ₹1,000 monthly budget for December 2026.'
  );
  const over = alert('budget.exceeded', 'Monthly spending is ₹21,000 against your ₹20,000 monthly budget.', 2);

  function Harness({ onNearing }: { onNearing?: (line: string) => void }) {
    const offer = useBudgetAlert('token', onNearing);
    React.useEffect(() => {
      void offer(new Set());
    }, [offer]);
    return null;
  }
  const show = async (list: notifications.AppNotification[], onNearing?: (line: string) => void) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ notifications: list }) });
    return render(
      <AppDialogProvider>
        <Harness onNearing={onNearing} />
        <AppToastHost />
      </AppDialogProvider>
    );
  };

  it('nearing is a line with View, not a dialog', async () => {
    await show([near]);
    await screen.findByText('Food budget: 90% used');
    expect(screen.queryByText('Later')).toBeNull();
    expect(hasSessionInterruption()).toBe(false);
    await fireEvent.press(screen.getByLabelText('View: Food budget: 90% used'));
    expect(mockPush).toHaveBeenCalledWith('/budgets');
    expect(screen.queryByText('Food budget: 90% used')).toBeNull();
  });

  it('Home puts the line on its own Saved toast', async () => {
    const onNearing = jest.fn();
    await show([near], onNearing);
    await waitFor(() => expect(onNearing).toHaveBeenCalledWith('Food budget: 90% used'));
    expect(useAppToast.getState().toast).toBeNull();
  });

  it('exceeded still stops, and wins when one save trips both', async () => {
    await show([near, over]);
    await screen.findByText('Budget exceeded');
    expect(screen.getByText('View Budgets')).toBeTruthy();
    expect(screen.queryByText('Food budget: 90% used')).toBeNull();
    expect(hasSessionInterruption()).toBe(true);
  });
});

describe('the plans sheet after a save', () => {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const iso = (at: number) => new Date(at).toISOString();
  const plans = [
    {
      code: 'monthly',
      name: 'Monthly',
      billing_interval: 'monthly',
      price_minor: 14900,
      currency: 'INR',
      included_credits: 3600,
      daily_credit_limit: 300,
      checkout_enabled: true,
    },
  ] as billing.BillingPlan[];
  const status = {
    subscription_status: 'free',
    credits: {
      total_credits_remaining: 400,
      daily_limit: 50,
      daily_credits_used: 0,
      daily_credits_remaining: 50,
      reset_at: '',
      grants: [
        {
          id: 1,
          source: 'free_trial',
          credits_granted: 1000,
          credits_remaining: 400,
          valid_from: iso(now - 15 * DAY),
          expires_at: iso(now + 15 * DAY),
        },
      ],
    },
  } as unknown as billing.BillingStatus;
  const usage = [0, 1, 2].map((ago) => ({ started_at: iso(now - ago * DAY - 1000), final_credits: 10 }));

  beforeEach(() => {
    jest.useFakeTimers({ now });
    jest.spyOn(billing, 'fetchBillingStatus').mockResolvedValue(status);
    jest.spyOn(billing, 'fetchBillingPlans').mockResolvedValue(plans);
    jest
      .spyOn(billing, 'fetchAIUsage')
      .mockResolvedValue({ events: usage as billing.AIUsageEvent[], total: 3, page: 1, page_size: 100 });
  });
  afterEach(() => jest.useRealTimers());

  const save = async () => {
    const hook = await renderHook(() => usePlansPrompt({ token: 'token', isGuest: false, isBusy: () => false }));
    await act(async () => {
      hook.result.current.considerAfterSave();
      await jest.advanceTimersByTimeAsync(1600);
    });
    return hook;
  };

  it('opens with what they used this week', async () => {
    const hook = await save();
    expect(hook.result.current.sheet).toMatchObject({
      visible: true,
      reason: 'half_used',
      use: { days: 3, creditsThisWeek: 30 },
    });
    expect(claimSessionPopup('gift')).toBe(false);
  });

  it('stays away when anything has interrupted the session', async () => {
    noteSessionQuestion();
    const hook = await save();
    expect(hook.result.current.sheet.visible).toBe(false);
    expect(billing.fetchBillingStatus).not.toHaveBeenCalled();
  });

  it('says the number, and offers Not now as a button of its own', async () => {
    const onClose = jest.fn();
    await render(
      <PlansOfferSheet
        visible
        plans={plans}
        status={status}
        reason="half_used"
        use={{ days: 3, creditsThisWeek: 38 }}
        onChoose={jest.fn()}
        onClose={onClose}
      />
    );
    expect(screen.getByText(/You’ve used 38 AI credits this week\./)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plans-offer-not-now'));
    expect(onClose).toHaveBeenCalled();
  });
});

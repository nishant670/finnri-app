/**
 * SEC-9 follow-up: nothing opens over the re-lock's PIN screen. On Android the
 * modal shown last sits on top, so a dialog raised while the lock is up (an
 * invite fetched on return, a failed save's alert) waits for the unlock, and a
 * sheet that was already open stays open under it.
 */
import React, { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { SplitInvitePrompt } from '@/components/split/SplitInvitePrompt';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { AppDialogProvider, useAppDialog } from '@/components/ui/AppDialogProvider';
import { ThemedConfirmDialog } from '@/components/ui/ThemedConfirmDialog';
import { useAuthStore } from '@/hooks/use-auth-store';
import { LockSurfaceContext } from '@/hooks/use-relock-gate';
import { RELOCK_AFTER_MS, unlockApp, useAppRelock } from '@/lib/app-relock';
import { settleLaunch } from '@/lib/launch-handoff';
import { resetSessionPopups } from '@/lib/session-popups';
import { resetDeferredSplitInvites } from '@/lib/split-invite-deferrals';
import { fetchPendingSplitGroupInvites } from '@/lib/splits';

jest.mock('@/lib/splits', () => ({
  fetchPendingSplitGroupInvites: jest.fn(),
  acceptSplitGroupInvite: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const fetchPending = jest.mocked(fetchPendingSplitGroupInvites);

const invite = {
  id: 1,
  token: 'token-1',
  group_id: 1,
  group_name: 'Goa',
  owner_name: 'Nishant',
  created_at: '2026-12-15T00:00:00Z',
};

const lock = () => act(() => useAppRelock.setState({ locked: true }));
/** As the PIN screen does, plus the tick `onAppUnlocked` waits. */
const unlock = async () => {
  await act(async () => {
    unlockApp();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(async () => {
  jest.clearAllMocks();
  await resetDeferredSplitInvites();
  resetSessionPopups();
  useAppRelock.setState({ locked: false, backgroundedAt: null });
  useAuthStore.setState({
    token: 'auth-token',
    user: { id: 1, has_pin: true } as never,
  });
  settleLaunch({ toHome: false });
});

describe('a dialog asked for while the re-lock is up', () => {
  function AlertOnMount() {
    const dialog = useAppDialog();
    useEffect(() => {
      void dialog.alert({ title: 'Could not save', message: 'Try again.', tone: 'error' });
    }, [dialog]);
    return null;
  }

  it('is not shown until the unlock, then shows (queued, not lost)', async () => {
    await lock();
    await render(
      <AppDialogProvider>
        <AlertOnMount />
      </AppDialogProvider>
    );
    expect(screen.queryByText('Could not save')).toBeNull();

    await unlock();
    expect(screen.getByText('Could not save')).toBeTruthy();
  });

  it('a confirm dialog opening under the lock waits too', async () => {
    const props = {
      title: 'Join Goa?',
      message: 'Nishant added you to Goa.',
      confirmLabel: 'Accept',
      onCancel: jest.fn(),
      onConfirm: jest.fn(),
    };
    const view = await render(<ThemedConfirmDialog {...props} visible={false} />);
    await lock();
    await view.rerender(<ThemedConfirmDialog {...props} visible />);
    expect(screen.queryByText('Join Goa?')).toBeNull();

    await unlock();
    expect(screen.getByText('Join Goa?')).toBeTruthy();
  });

  it('one already open when the lock comes up stays open under it', async () => {
    await render(
      <AnimatedBottomSheet visible onClose={jest.fn()}>
        <Text>half-typed form</Text>
      </AnimatedBottomSheet>
    );
    await lock();
    expect(screen.getByText('half-typed form')).toBeTruthy();
  });

  it('a sheet asked for while locked waits for the unlock', async () => {
    const view = await render(
      <AnimatedBottomSheet visible={false} onClose={jest.fn()}>
        <Text>plans</Text>
      </AnimatedBottomSheet>
    );
    await lock();
    await view.rerender(
      <AnimatedBottomSheet visible onClose={jest.fn()}>
        <Text>plans</Text>
      </AnimatedBottomSheet>
    );
    expect(screen.queryByText('plans')).toBeNull();

    await unlock();
    expect(screen.getByText('plans')).toBeTruthy();
  });

  it("the lock's own content is never held back", async () => {
    await lock();
    await render(
      <LockSurfaceContext.Provider value>
        <ThemedConfirmDialog
          visible
          title="Switch account?"
          message="You will be signed out."
          confirmLabel="Switch"
          onCancel={jest.fn()}
          onConfirm={jest.fn()}
        />
      </LockSurfaceContext.Provider>
    );
    expect(screen.getByText('Switch account?')).toBeTruthy();
  });
});

describe('the split invite prompt under the re-lock', () => {
  const renderPrompt = () =>
    render(
      <AppDialogProvider>
        <SplitInvitePrompt />
      </AppDialogProvider>
    );

  it('does not fetch while locked, and does once unlocked', async () => {
    fetchPending.mockResolvedValue([invite]);
    await lock();
    await renderPrompt();
    expect(fetchPending).not.toHaveBeenCalled();
    expect(screen.queryByText('Join Goa?')).toBeNull();

    await unlock();
    expect(fetchPending).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Join Goa?')).toBeTruthy();
  });

  it('does not fetch on the return that is about to lock', async () => {
    fetchPending.mockResolvedValue([invite]);
    // An hour in the background, and this check runs before the lock's own
    // AppState listener has.
    useAppRelock.setState({ backgroundedAt: Date.now() - RELOCK_AFTER_MS - 1 });
    await renderPrompt();

    expect(fetchPending).not.toHaveBeenCalled();
    expect(useAppRelock.getState().locked).toBe(true);
  });

  it('fetches nothing for a person who switched account at the lock', async () => {
    fetchPending.mockResolvedValue([invite]);
    await lock();
    await renderPrompt();

    await act(async () => {
      unlockApp();
      useAuthStore.setState({ token: null, user: null });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetchPending).not.toHaveBeenCalled();
  });
});

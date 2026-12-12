import { fireEvent, render, waitFor, within } from '@testing-library/react-native';

import { FriendSettlementsModal } from '@/components/split/modals/FriendSettlementsModal';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import type { SplitActivityItem, SplitFriend } from '@/lib/splits';

const settlement = (overrides: Partial<SplitActivityItem>): SplitActivityItem => ({
  id: `settlement-${overrides.record_id ?? 1}`,
  type: 'settlement',
  record_id: 1,
  title: 'Settlement',
  date: '2026-12-07',
  amount: 100,
  friend_id: 7,
  direction: 'friend_paid_user',
  status: 'confirmed',
  created_at: '2026-12-07T10:00:00Z',
  ...overrides,
});

const biwi: SplitFriend = { id: 7, name: 'Biwi' } as SplitFriend;

const items = [
  // Mine: I recorded paying her.
  settlement({ record_id: 1, amount: 500, direction: 'user_paid_friend', status: 'pending' }),
  // Hers: she recorded paying me, waiting on me.
  settlement({ record_id: 2, amount: 700, actor_name: 'Biwi', status: 'pending', date: '2026-12-08' }),
];

const calls = (method: string, path: string) =>
  (global.fetch as jest.Mock).mock.calls.filter(
    ([input, init]) => new URL(String(input)).pathname === path && (init?.method ?? 'GET') === method
  );

const serve = (deleteStatus = 200) => {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === 'DELETE') {
      return new Response(JSON.stringify(deleteStatus === 200 ? { ok: true } : { error: 'not_found' }), {
        status: deleteStatus,
      });
    }
    if (url.pathname.endsWith('/deny')) {
      return new Response(JSON.stringify({ id: 2, amount: '700.00', status: 'denied' }), { status: 200 });
    }
    return new Response(JSON.stringify({ items, total: items.length }), { status: 200 });
  }) as unknown as typeof fetch;
};

const renderHistory = (onChanged = jest.fn()) =>
  render(
    <AppDialogProvider>
      <FriendSettlementsModal friend={biwi} onClose={jest.fn()} onSettleUp={jest.fn()} onChanged={onChanged} />
    </AppDialogProvider>
  );

describe('friend Settlements: delete and Already recorded', () => {
  beforeEach(() => {
    useAuthStore.setState({ token: 'session' });
  });

  afterEach(() => {
    useAuthStore.setState({ token: null });
  });

  it('offers Delete only on the rows the reader recorded', async () => {
    serve();
    const screen = await renderHistory();
    await waitFor(() => expect(screen.getByTestId('friend-settlement-history')).toBeTruthy());

    expect(screen.getByTestId('settlement-delete-1')).toBeTruthy();
    expect(screen.queryByTestId('settlement-delete-2')).toBeNull();
    // Already recorded is the receiver's answer, so only on hers.
    expect(screen.getByTestId('settlement-already-2')).toBeTruthy();
    expect(screen.queryByTestId('settlement-already-1')).toBeNull();
  });

  it('asks, then deletes the reader’s own payment and refreshes', async () => {
    serve();
    const onChanged = jest.fn();
    const screen = await renderHistory(onChanged);
    await waitFor(() => expect(screen.getByTestId('settlement-delete-1')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('settlement-delete-1'));
    expect(await screen.findByText('Remove this ₹500 payment? It comes off both your balances.')).toBeTruthy();
    const deletes = screen.getAllByText('Delete');
    await fireEvent.press(deletes[deletes.length - 1]);

    await waitFor(() => expect(calls('DELETE', '/v1/split/settlements/1')).toHaveLength(1));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('deletes nothing when the reader keeps it', async () => {
    serve();
    const screen = await renderHistory();
    await waitFor(() => expect(screen.getByTestId('settlement-delete-1')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('settlement-delete-1'));
    await fireEvent.press(await screen.findByText('Keep it'));

    expect(calls('DELETE', '/v1/split/settlements/1')).toHaveLength(0);
  });

  it('says it could not remove it on a server without deleting', async () => {
    serve(404);
    const screen = await renderHistory();
    await waitFor(() => expect(screen.getByTestId('settlement-delete-1')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('settlement-delete-1'));
    await screen.findByText('Delete this payment?');
    const deletes = screen.getAllByText('Delete');
    await fireEvent.press(deletes[deletes.length - 1]);

    expect(await screen.findByText(/^Couldn't remove it/)).toBeTruthy();
  });

  it('denies hers with the already_recorded reason', async () => {
    serve();
    const screen = await renderHistory();
    await waitFor(() => expect(screen.getByTestId('settlement-already-2')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('settlement-already-2'));
    const dialog = await screen.findByText('Already recorded?');
    expect(dialog).toBeTruthy();
    const buttons = screen.getAllByText('Already recorded');
    await fireEvent.press(buttons[buttons.length - 1]);

    await waitFor(() => expect(calls('POST', '/v1/split/settlements/2/deny')).toHaveLength(1));
    expect(JSON.parse(String(calls('POST', '/v1/split/settlements/2/deny')[0][1]?.body))).toEqual({
      reason: 'already_recorded',
    });
    expect(within(screen.getByTestId('friend-settlement-history')).getByTestId('settlement-row-2')).toBeTruthy();
  });
});

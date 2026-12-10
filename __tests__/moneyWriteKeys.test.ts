import { refreshAfterMoneyWriteConflict } from '@/lib/idempotency-key';
import { createSplitBill, createSplitSettlement } from '@/lib/splits';
import { recordStatementPayment } from '@/lib/statements';

it('sends the caller’s attempt key for each supported money write', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(JSON.stringify({ id: 1, participants: [] }), { status: 201 }),
  );
  try {
    await createSplitBill('session-test', {
      title: 'Dinner',
      total_amount: 100,
      date: '2026-12-01',
      participants: [{ friend_id: 1, share_amount: 50, direction: 'friend_owes_user' }],
    }, 'bill-attempt');
    await createSplitSettlement('session-test', {
      friend_id: 1, amount: 50, date: '2026-12-01', direction: 'friend_paid_user',
    }, 'settlement-attempt');
    await recordStatementPayment('session-test', 1, { amount: 100 }, 'card-attempt');
    expect(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key')))
      .toEqual(['bill-attempt', 'settlement-attempt', 'card-attempt']);
  } finally {
    fetch.mockRestore();
  }
});

it.each([
  ['idempotency_key_reused', 'This was already saved. Check the latest details.'],
  ['idempotency_key_deleted', 'This was already saved, then deleted.'],
])('explains %s and refreshes each money screen', async (code, message) => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(JSON.stringify({ error: code }), { status: 409 }),
  );
  try {
    const writes = [
      createSplitBill('session-test', {
        title: 'Dinner',
        total_amount: 100,
        date: '2026-12-01',
        participants: [{ friend_id: 1, share_amount: 50, direction: 'friend_owes_user' }],
      }, 'bill-attempt'),
      createSplitSettlement('session-test', {
        friend_id: 1, amount: 50, date: '2026-12-01', direction: 'friend_paid_user',
      }, 'settlement-attempt'),
      recordStatementPayment('session-test', 1, { amount: 100 }, 'card-attempt'),
    ];
    const rejected = await Promise.allSettled(writes);
    for (const result of rejected) {
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') {
        const refresh = jest.fn().mockResolvedValue(undefined);
        await expect(refreshAfterMoneyWriteConflict(result.reason, refresh)).resolves.toBe(message);
        expect(refresh).toHaveBeenCalledTimes(1);
      }
    }
  } finally {
    fetch.mockRestore();
  }
});

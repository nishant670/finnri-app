import type { Account } from '@/lib/accounts';
import { buildTransactionListItems, type TransactionListItem } from '@/lib/transaction-list';
import { mapEntryToTransaction } from '@/lib/transactions';
import {
  canMakeTransfer,
  canTransferWith,
  createTransfer,
  fetchTransfers,
  parseTransferAmount,
  transferListTitle,
  transferRowFor,
  type Transfer,
} from '@/lib/transfers';

const account = (over: Partial<Account>): Account =>
  ({ id: 1, type: 'bank', name: 'ICICI Bank', color: '', is_default: false, ...over }) as Account;

const bank = account({ id: 1, type: 'bank', name: 'ICICI Bank', linked_account_id: null });
const wallet = account({ id: 2, type: 'wallet', name: 'Paytm', linked_account_id: null });
const card = account({ id: 3, type: 'credit_card', name: 'HDFC Millennia' });
const payLater = account({ id: 4, type: 'credit_card', credit_kind: 'pay_later', name: 'LazyPay' });
const debit = account({ id: 5, type: 'debit_card', name: 'ICICI Debit', linked_account_id: 1 });
const cash = account({ id: 6, type: 'cash', name: 'Cash', linked_account_id: null });
const accounts = [bank, wallet, card, payLater, debit, cash];

const transfer = (over: Partial<Transfer> = {}): Transfer => ({
  id: 9,
  from_account_id: 1,
  to_account_id: 2,
  amount: 2000,
  date: '2026-07-02',
  note: '',
  ...over,
});

describe('which accounts money can move between', () => {
  it('offers accounts that hold money, and not cards or linked ways to pay', () => {
    expect(accounts.filter(canTransferWith).map((item) => item.name)).toEqual(['ICICI Bank', 'Paytm', 'Cash']);
    expect(canMakeTransfer(accounts)).toBe(true);
    expect(canMakeTransfer([bank, card, debit])).toBe(false);
  });
});

describe('a transfer as each account sees it', () => {
  it('reads as money out on one side and money in on the other, never as spending', () => {
    const out = transferRowFor(transfer({ note: 'Top up' }), bank.id, accounts);
    expect(out).toMatchObject({ direction: 'out', title: 'Moved to Paytm', amountLabel: '−₹2,000', meta: 'Transfer · Top up' });
    const into = transferRowFor(transfer(), wallet.id, accounts);
    expect(into).toMatchObject({ direction: 'in', title: 'Moved from ICICI Bank', amountLabel: '+₹2,000', meta: 'Transfer' });
  });

  it("counts a linked card's old transfers as its bank's", () => {
    const fromCard = transferRowFor(transfer({ from_account_id: debit.id, to_account_id: cash.id }), bank.id, accounts);
    expect(fromCard).toMatchObject({ direction: 'out', title: 'Moved to Cash' });
  });

  it('names a removed account plainly', () => {
    expect(transferListTitle(transfer({ to_account_id: 99 }), accounts)).toBe('ICICI Bank → an account you removed');
  });

  it('reads typed amounts', () => {
    expect(parseTransferAmount('2,000')).toBe(2000);
    expect(parseTransferAmount('₹ 1,50,000.505')).toBe(150000.51);
    expect(parseTransferAmount('0')).toBe(0);
    expect(parseTransferAmount('abc')).toBe(0);
  });
});

describe('the transfers API', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('answers null against an API without transfers, so screens hide them', async () => {
    global.fetch = jest.fn(async () => new Response('404 page not found', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchTransfers('t', { accountId: 1 })).resolves.toBeNull();
  });

  it('reads the list and sends the key that makes a retry safe', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ ...transfer(), amount: '2000.00' }), { status: 201 });
      }
      return new Response(JSON.stringify({ transfers: [{ ...transfer(), date: '2026-07-02T00:00:00Z' }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const list = await fetchTransfers('t', { accountId: 1, limit: 10 });
    expect(list).toEqual([transfer()]);
    expect(calls[0].url).toMatch(/\/v1\/transfers\?account_id=1&limit=10$/);

    const saved = await createTransfer('t', { from_account_id: 1, to_account_id: 2, amount: 2000, date: '2026-07-02' }, 'transfer-abc');
    expect(saved.amount).toBe(2000);
    expect((calls[1].init?.headers as Record<string, string>)['Idempotency-Key']).toBe('transfer-abc');
  });

  it("puts the server's field messages under their labels", async () => {
    global.fetch = jest.fn(
      async () =>
        new Response(
          JSON.stringify({ error: 'invalid_transfer', fields: { to_account_id: 'is a credit card; pay its bill with Pay bill, not a transfer' } }),
          { status: 422 }
        )
    ) as unknown as typeof fetch;
    await expect(
      createTransfer('t', { from_account_id: 1, to_account_id: 3, amount: 10, date: '2026-07-02' })
    ).rejects.toMatchObject({ status: 422, fields: { to_account_id: expect.stringContaining('Pay bill') } });
  });
});

describe('transfers in the transactions list', () => {
  const row = (id: number, date: string, amount: number) =>
    mapEntryToTransaction({ id, title: `Entry ${id}`, amount, type: 'expense', date });
  const outline = (items: TransactionListItem[]) =>
    items.map((item) =>
      item.kind === 'day'
        ? `${item.title} ${item.total}`
        : item.kind === 'transfer'
          ? `  transfer ${item.transfer.id}`
          : `  ${item.transaction.id}`
    );
  const july2 = row(1, '2026-07-02', 100);
  const july1 = row(3, '2026-07-01', 20);

  it("sits under its day after the transactions, out of the day's total", () => {
    const items = buildTransactionListItems([july2, july1], {
      sort: 'newest',
      hasMore: false,
      transfers: [transfer({ id: 9, date: '2026-07-02' }), transfer({ id: 10, date: '2026-06-30', amount: 500 })],
    });
    const june30 = mapEntryToTransaction({ id: 0, title: 'x', amount: 1, type: 'expense', date: '2026-06-30' }).section;
    expect(outline(items)).toEqual([
      `${july2.section} -100`,
      '  1',
      '  transfer 9',
      `${july1.section} -20`,
      '  3',
      // A day with only a transfer has no spending total to show.
      `${june30} null`,
      '  transfer 10',
    ]);
    // The day's card closes on the transfer, not on the last transaction.
    expect(items[1]).toMatchObject({ kind: 'row', groupFirst: true, groupLast: false });
    expect(items[2]).toMatchObject({ kind: 'transfer', groupFirst: false, groupLast: true });
    expect(items[6]).toMatchObject({ kind: 'transfer', groupFirst: true, groupLast: true });
    // One line between rows: the transaction above draws its own, so the
    // first transfer after it draws none; a second transfer does.
    expect(items[2]).toMatchObject({ dividerAbove: false });
    const two = buildTransactionListItems([july2], {
      sort: 'newest',
      hasMore: false,
      transfers: [transfer({ id: 9 }), transfer({ id: 11 })],
    });
    expect(two.filter((item) => item.kind === 'transfer').map((item) => item.kind === 'transfer' && item.dividerAbove)).toEqual([false, true]);
  });

  it('waits for the page that reaches its day', () => {
    const items = buildTransactionListItems([july2], {
      sort: 'newest',
      hasMore: true,
      transfers: [transfer({ id: 10, date: '2026-06-30' })],
    });
    expect(outline(items)).toEqual([`${july2.section} null`, '  1']);
  });

  it('stays out of an amount ranking', () => {
    const items = buildTransactionListItems([july2, july1], {
      sort: 'highest',
      hasMore: false,
      transfers: [transfer()],
    });
    expect(items.some((item) => item.kind === 'transfer')).toBe(false);
  });
});

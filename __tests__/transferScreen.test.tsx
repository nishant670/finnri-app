import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import TransferScreenRoute from '@/app/transfers/manage';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';

const TransferScreen = () => (
  <AppDialogProvider>
    <TransferScreenRoute />
  </AppDialogProvider>
);
import * as accountsLib from '@/lib/accounts';
import * as transfersLib from '@/lib/transfers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const base = { color: '', is_default: false, linked_account_id: null };
const bank = { ...base, id: 1, type: 'bank', name: 'ICICI Bank', summary: { running_balance: 50000 } };
const wallet = { ...base, id: 2, type: 'wallet', name: 'Paytm', summary: { running_balance: 500 } };
const card = { ...base, id: 3, type: 'credit_card', name: 'HDFC Millennia' };
const debit = { ...base, id: 4, type: 'debit_card', name: 'ICICI Debit', linked_account_id: 1 };

describe('Transfer screen', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockParams = {};
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank, wallet, card, debit] as never);
  });

  it('moves money from the account it was opened on, with one key for retries', async () => {
    mockParams = { from: '1' };
    const create = jest.spyOn(transfersLib, 'createTransfer').mockRejectedValueOnce(new Error('offline'));
    const ui = await render(<TransferScreen />);
    await ui.findByText('Move money');
    // Only accounts that hold money are offered.
    expect(ui.queryByLabelText('HDFC Millennia')).toBeNull();
    expect(ui.queryByLabelText('ICICI Debit')).toBeNull();
    expect(ui.getByText(/not counted as spending/)).toBeTruthy();

    const [fromBank] = ui.getAllByLabelText('ICICI Bank');
    expect(fromBank.props.accessibilityState).toMatchObject({ selected: true });
    // The same account cannot be both ends.
    expect(ui.getAllByLabelText('ICICI Bank')[1].props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(ui.getAllByLabelText('Paytm')[1]);
    await fireEvent.changeText(ui.getByPlaceholderText('2,000'), '2,000');
    await fireEvent.changeText(ui.getByLabelText('Note'), 'Top up');
    await fireEvent.press(ui.getByTestId('transfer-save'));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toMatchObject({ from_account_id: 1, to_account_id: 2, amount: 2000, note: 'Top up' });
    const key = create.mock.calls[0][2];
    expect(key).toMatch(/^transfer-/);

    create.mockResolvedValueOnce({ id: 9 } as never);
    await fireEvent.press(ui.getByTestId('transfer-save'));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1][2]).toBe(key);
  });

  it('leaves, with the list refreshed, when the first send turns out to have saved', async () => {
    mockParams = { from: '1' };
    const { ApiError } = jest.requireActual('@/lib/api-error');
    jest
      .spyOn(transfersLib, 'createTransfer')
      .mockRejectedValue(new ApiError('reused', 409, 'idempotency_key_reused'));
    const { router } = jest.requireMock('expo-router');
    router.back.mockClear();
    const ui = await render(<TransferScreen />);
    await ui.findByText('Move money');
    await fireEvent.press(ui.getAllByLabelText('Paytm')[1]);
    await fireEvent.changeText(ui.getByPlaceholderText('2,000'), '500');
    await fireEvent.press(ui.getByTestId('transfer-save'));
    expect(await ui.findByText('Already saved')).toBeTruthy();
    await fireEvent.press(ui.getByText('OK'));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('edits a transfer and can delete it', async () => {
    mockParams = { id: '9' };
    jest
      .spyOn(transfersLib, 'fetchTransfer')
      .mockResolvedValue({ id: 9, from_account_id: 1, to_account_id: 2, amount: 2000, date: '2026-12-01', note: '' });
    const update = jest.spyOn(transfersLib, 'updateTransfer').mockResolvedValue({ id: 9 } as never);
    const ui = await render(<TransferScreen />);
    await ui.findByText('Save changes');
    await fireEvent.changeText(ui.getByPlaceholderText('2,000'), '300');
    await fireEvent.press(ui.getByTestId('transfer-save'));
    await waitFor(() => expect(update).toHaveBeenCalledWith('test-token', 9, expect.objectContaining({ amount: 300, date: '2026-12-01' })));
    expect(ui.getByTestId('transfer-delete')).toBeTruthy();
  });

  it('asks for a second account when there is only one to move money from', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank, card, debit] as never);
    const ui = await render(<TransferScreen />);
    expect(await ui.findByText('Add another account first')).toBeTruthy();
  });
});

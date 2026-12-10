import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import ManageAccountScreen from '@/app/accounts/manage';
import { AccountLinkPrompt } from '@/components/accounts/AccountLinkPrompt';
import * as accountsLib from '@/lib/accounts';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const bank = {
  id: 1,
  type: 'bank',
  name: 'ICICI Bank ••8992',
  color: '#000',
  provider: 'ICICI Bank',
  provider_id: 'icici',
  last4: '8992',
  linked_account_id: null,
  summary: { running_balance: 113535 },
};
const secondBank = { ...bank, id: 4, name: 'HDFC Bank', provider: 'HDFC Bank', provider_id: 'hdfc', last4: '' };

describe('Pays from, on a debit card or UPI account', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(accountsLib, 'fetchAccountProviders').mockResolvedValue([]);
  });

  it('links a new debit card to the only bank account and asks for no balance', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank] as never);
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 2, type: 'debit_card', name: 'Debit', color: '#000', linked_account_id: 1 } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-debit_card'));

    expect(await ui.findByTestId('pays-from-field')).toBeTruthy();
    await waitFor(() =>
      expect(ui.getByTestId('pays-from-1').props.accessibilityState).toMatchObject({ selected: true })
    );
    expect(ui.getByText('Balance ₹1,13,535')).toBeTruthy();
    expect(ui.getByText(/No balance to type\. ICICI Bank ••8992 holds the money/)).toBeTruthy();
    // The fold no longer holds a balance field for it.
    expect(ui.getByText('Colour, default')).toBeTruthy();

    await fireEvent.press(ui.getByTestId('account-save'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const payload = save.mock.calls[0][1];
    expect(payload).toMatchObject({ type: 'debit_card', linked_account_id: 1, balance: 0 });
    expect(payload).not.toHaveProperty('current_balance');
  });

  it('leaves it unlinked when asked to, and the balance comes back', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank] as never);
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 2, type: 'upi', name: 'UPI', color: '#000', linked_account_id: null } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-upi'));
    await waitFor(() =>
      expect(ui.getByTestId('pays-from-1').props.accessibilityState).toMatchObject({ selected: true })
    );

    await fireEvent.press(ui.getByTestId('pays-from-none'));
    expect(ui.getByTestId('pays-from-none').props.accessibilityState).toMatchObject({ selected: true });
    expect(ui.getByText('Balance, colour, default')).toBeTruthy();

    await fireEvent.press(ui.getByTestId('account-save'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).toMatchObject({ type: 'upi', linked_account_id: 0 });
  });

  it('does not guess between two bank accounts for a UPI account', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank, secondBank] as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-upi'));
    expect(await ui.findByTestId('pays-from-4')).toBeTruthy();
    expect(ui.getByTestId('pays-from-none').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('offers nothing against an API that does not know linking', async () => {
    const older = { id: 1, type: 'bank', name: 'ICICI Bank', color: '#000' };
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([older] as never);
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 2, type: 'debit_card', name: 'Debit', color: '#000' } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-debit_card'));
    await waitFor(() => expect(accountsLib.fetchAccounts).toHaveBeenCalled());
    expect(ui.queryByTestId('pays-from-field')).toBeNull();

    await fireEvent.press(ui.getByTestId('account-save'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).not.toHaveProperty('linked_account_id');
  });

  it('adds UPI to a bank account just added, in one tap', async () => {
    // Nothing before the bank account is added; it is there on the next load.
    jest
      .spyOn(accountsLib, 'fetchAccounts')
      .mockResolvedValueOnce([] as never)
      .mockResolvedValue([bank] as never);
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValueOnce(bank as never)
      .mockResolvedValueOnce({ id: 3, type: 'upi', name: 'UPI · ICICI Bank', color: '#000', linked_account_id: 1 } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    await fireEvent.press(ui.getByTestId('account-save'));

    await fireEvent.press(await ui.findByTestId('account-success-add-upi'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1]).toMatchObject({ type: 'upi', name: 'UPI · ICICI Bank', linked_account_id: 1 });
    expect(await ui.findByText('UPI added')).toBeTruthy();

    // "Add its debit card" reopens the form as a debit card, already linked.
    await fireEvent.press(ui.getByTestId('account-success-add-debit-card'));
    expect(await ui.findByText('Save card')).toBeTruthy();
    await waitFor(() =>
      expect(ui.getByTestId('pays-from-1').props.accessibilityState).toMatchObject({ selected: true })
    );
  });
});

describe('the one-time link prompt', () => {
  const way = { id: 2, type: 'debit_card', name: 'ICICI Bank ••1136', color: '#000', linked_account_id: null };

  it('links on yes and remembers a no', async () => {
    const onLink = jest.fn();
    const onDismiss = jest.fn();
    const ui = await render(
      <AccountLinkPrompt
        suggestion={{ way, bank } as never}
        busy={false}
        error={null}
        onLink={onLink}
        onChoose={jest.fn()}
        onDismiss={onDismiss}
      />
    );
    expect(ui.getByText('ICICI Bank ••1136 is a debit card. Does it pay from ICICI Bank ••8992?')).toBeTruthy();
    await fireEvent.press(ui.getByText('Yes, link it'));
    expect(onLink).toHaveBeenCalledTimes(1);
    await fireEvent.press(ui.getByText('Not now'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('asks which account when there is no one answer', async () => {
    const onChoose = jest.fn();
    const ui = await render(
      <AccountLinkPrompt
        suggestion={{ way, bank: null } as never}
        busy={false}
        error={null}
        onLink={jest.fn()}
        onChoose={onChoose}
        onDismiss={jest.fn()}
      />
    );
    await fireEvent.press(ui.getByText('Choose account'));
    expect(onChoose).toHaveBeenCalledTimes(1);
  });
});

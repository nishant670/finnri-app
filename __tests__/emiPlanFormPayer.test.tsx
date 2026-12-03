import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { EMIPlanFormSheet } from '@/components/statements/EMIPlanFormSheet';
import { DatePickerProvider } from '@/components/ui/DatePickerProvider';
import * as splits from '@/lib/splits';

/**
 * "Who pays this EMI?" on the new-plan form: Me is the plan as it always was;
 * Someone else asks for the friend and hands their terms over with the plan.
 */

jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const rahul = { id: 4, name: 'Rahul Sharma', phone: '98765 43210', linked_user_id: 77 } as splits.SplitFriend;

const renderForm = async () => {
  const onSubmit = jest.fn();
  await render(
    <DatePickerProvider>
      <EMIPlanFormSheet
        visible
        cardName="HDFC Regalia"
        submitting={false}
        error={null}
        onClose={jest.fn()}
        onSubmit={onSubmit}
      />
    </DatePickerProvider>
  );
  await fireEvent.changeText(screen.getByPlaceholderText('iPhone 17'), 'Phone for mom');
  await fireEvent.changeText(screen.getByPlaceholderText('60,000'), '30000');
  return onSubmit;
};

describe('the new EMI plan form', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(splits, 'fetchSplitFriends').mockResolvedValue([rahul]);
  });

  it('creates a plan of your own when nobody else pays', async () => {
    const onSubmit = await renderForm();
    expect(screen.queryByText('Pick a friend')).toBeNull();
    await fireEvent.press(screen.getByText('Create plan'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [payload, payer] = onSubmit.mock.calls[0];
    expect(payload).toEqual(expect.objectContaining({ title: 'Phone for mom', principal: 30000 }));
    expect(payer).toBeUndefined();
  });

  it('waits for a friend to be picked before a plan somebody else pays can be created', async () => {
    const onSubmit = await renderForm();
    await fireEvent.press(screen.getByTestId('emi-payer-someone-else'));

    expect(await screen.findByText('Pick a friend')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create plan'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('hands the friend over with the plan, leaving blank terms to follow the card', async () => {
    const onSubmit = await renderForm();
    await fireEvent.press(screen.getByTestId('emi-payer-someone-else'));
    await fireEvent.press(await screen.findByLabelText('Pick who is paying'));
    await fireEvent.press(await screen.findByText('Rahul Sharma'));

    expect(await screen.findByLabelText('Paying: Rahul Sharma. Change')).toBeTruthy();
    expect(screen.getByText('Rahul pays each month')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create plan'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const [payload, payer] = onSubmit.mock.calls[0];
    expect(payload).toEqual(expect.objectContaining({ title: 'Phone for mom', principal: 30000 }));
    expect(payer).toEqual({ friend_id: 4 });
  });

  it('sends the terms that were typed, and holds the plan back on a day that cannot be', async () => {
    const onSubmit = await renderForm();
    await fireEvent.press(screen.getByTestId('emi-payer-someone-else'));
    await fireEvent.press(await screen.findByLabelText('Pick who is paying'));
    await fireEvent.press(await screen.findByText('Rahul Sharma'));
    await screen.findByLabelText('Paying: Rahul Sharma. Change');

    await fireEvent.changeText(screen.getByPlaceholderText('Same day the card bills'), '40');
    expect(await screen.findByText('The pay-by day has to be between 1 and 31.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create plan'));
    expect(onSubmit).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText('Same day the card bills'), '7');
    await fireEvent.changeText(screen.getByPlaceholderText('A processing fee, if any'), '199');
    await fireEvent.press(screen.getByText('Create plan'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][1]).toEqual({ friend_id: 4, first_month_extra: 199, pay_by_day: 7 });
  });
});

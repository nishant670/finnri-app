import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import React from 'react';

import { EMILetterSheet } from '@/components/statements/EMILetterSheet';
import { EMIPlanFormSheet } from '@/components/statements/EMIPlanFormSheet';
import { DatePickerProvider } from '@/components/ui/DatePickerProvider';
import * as emiLetter from '@/lib/emi-letter';
import { emiMonthsVary, letterTerms, type EMILetterRead } from '@/lib/emi-letter';
import { payerDraftFrom, payerInputFromDraft, emptyPayerDraft } from '@/lib/emi-payer-form';
import type { EMIPlanPayer } from '@/lib/emi-payer';
import { EMIPlanApiError, type EMIPlan } from '@/lib/emi-plans';
import * as splits from '@/lib/splits';
import * as uploads from '@/lib/uploads';

/** A bank's EMI letter filling the new-EMI form in. Every figure is made up. */

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

const read = (over: Partial<EMILetterRead> = {}): EMILetterRead => ({
  issuer: 'Example Bank',
  card_last4: '4321',
  merchant: 'Example Store',
  principal: 30000,
  annual_rate_pct: 12,
  tenure_months: 3,
  emi_amount: 10200.66,
  purchased_on: '2027-01-10',
  first_installment: '2027-02-05',
  gst_pct: 18,
  processing_fee: 199,
  fee_with_gst: 234.82,
  schedule: [
    { date: '2027-02-05', principal: 9900.66, interest: 300, charges: 54, amount: 10254.66 },
    { date: '2027-03-05', principal: 9999.67, interest: 200.99, charges: 36.18, amount: 10236.84 },
    { date: '2027-04-05', principal: 10099.67, interest: 100.99, charges: 18.18, amount: 10218.84 },
  ],
  schedule_source: 'letter',
  warnings: [],
  account_id: 3,
  source_entry: null,
  existing_plan: null,
  credits_charged: 25,
  ...over,
});

const pickPDF = async () => {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///letter.pdf', name: 'letter.pdf' }],
  });
  await fireEvent.press(screen.getByTestId('emi-letter-pdf'));
};

const renderForm = async (props: Partial<React.ComponentProps<typeof EMIPlanFormSheet>> = {}) => {
  const onSubmit = jest.fn();
  await render(
    <DatePickerProvider>
      <EMIPlanFormSheet
        visible
        cardName="My card"
        card={{ id: 3, last4: '4321' }}
        accounts={[{ id: 8, name: 'Other card' }]}
        submitting={false}
        error={null}
        onClose={jest.fn()}
        onSubmit={onSubmit}
        {...props}
      />
    </DatePickerProvider>
  );
  return onSubmit;
};

beforeEach(() => {
  jest.restoreAllMocks();
  jest
    .spyOn(splits, 'fetchSplitFriends')
    .mockResolvedValue([{ id: 4, name: 'Rahul Sharma' } as splits.SplitFriend]);
});

describe('an EMI made from the bank’s letter', () => {
  it('fills everything in and sends the bank’s own months with the letter', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(read());
    const onSubmit = await renderForm();
    await pickPDF();
    expect(await screen.findByDisplayValue('Example Store')).toBeTruthy();
    expect(screen.getByDisplayValue('30000')).toBeTruthy();
    expect(screen.getByText('₹10,489')).toBeTruthy(); // first month with the fee

    await fireEvent.press(screen.getByText('Create plan'));
    const [payload, payer, , letter] = onSubmit.mock.calls[0];
    expect(payload).toEqual(
      expect.objectContaining({
        title: 'Example Store',
        principal: 30000,
        annual_rate_pct: 12,
        tenure_months: 3,
        purchased_on: '2027-01-10',
        first_installment: '2027-02-05',
        schedule: read().schedule,
        gst_pct: 18,
        fee_with_gst: 234.82,
      })
    );
    expect(payer).toBeUndefined();
    expect(letter).toEqual({ source: expect.objectContaining({ kind: 'pdf' }) });
  });

  it('drops the bank’s months once the amount is changed, and the fee when it is switched off', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(read());
    const onSubmit = await renderForm();
    await pickPDF();
    await screen.findByDisplayValue('30000');
    await fireEvent.changeText(screen.getByDisplayValue('30000'), '27000');
    await fireEvent(
      screen.getByLabelText('Add the ₹235 processing fee to the first month'),
      'valueChange',
      false
    );
    await fireEvent.press(screen.getByText('Create plan'));
    const [payload] = onSubmit.mock.calls[0];
    expect(payload.principal).toBe(27000);
    expect(payload).not.toHaveProperty('schedule');
    expect(payload).not.toHaveProperty('emi_amount');
    expect(payload).not.toHaveProperty('fee_with_gst');
    expect(payload.gst_pct).toBe(18);
  });

  it('has a friend who pays the whole EMI follow what each month bills', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(read());
    const onSubmit = await renderForm();
    await pickPDF();
    await screen.findByDisplayValue('30000');
    await fireEvent.press(screen.getByTestId('emi-payer-someone-else'));
    await fireEvent.press(await screen.findByLabelText('Pick who is paying'));
    await fireEvent.press(await screen.findByText('Rahul Sharma'));
    await screen.findByLabelText('Paying: Rahul Sharma. Change');
    await fireEvent.press(screen.getByText('Create plan'));
    expect(onSubmit.mock.calls[0][1]).toEqual({ friend_id: 4, follow_card: true });
  });

  it('puts the EMI on the card the letter is for, and replaces the logged purchase', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(
      read({
        account_id: 8,
        source_entry: { id: 70, title: 'New phone', merchant: 'Shop', category: 'Shopping', date: '2027-01-10', amount: 30000 },
      })
    );
    const onSubmit = await renderForm();
    await pickPDF();
    expect(await screen.findByText('This letter is for Other card. The EMI goes on that card.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create plan'));
    const [payload, , , letter] = onSubmit.mock.calls[0];
    expect(payload).toEqual(expect.objectContaining({ title: 'New phone', source_entry_id: 70, category: 'Shopping' }));
    expect(letter.accountId).toBe(8);
  });

  it('offers the EMI that is already there instead of a second one', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(
      read({ existing_plan: { id: 7, account_id: 3, title: 'iPhone', principal: 30000, has_letter: false } })
    );
    const onAddToPlan = jest.fn();
    await renderForm({ onAddToPlan });
    await pickPDF();
    expect(await screen.findByText('Is this “iPhone”?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Yes, add the letter to it'));
    expect(onAddToPlan).toHaveBeenCalledWith(7, expect.objectContaining({ kind: 'pdf' }), expect.objectContaining({ principal: 30000 }));
  });

  it('asks for a file’s password and tries again with it', async () => {
    const reader = jest
      .spyOn(emiLetter, 'readEMILetter')
      .mockRejectedValueOnce(new EMIPlanApiError('This file has a password.', 422, 'statement_password_required'))
      .mockResolvedValueOnce(read());
    await renderForm();
    await pickPDF();
    await fireEvent.changeText(await screen.findByPlaceholderText('File password'), 'abcd');
    await fireEvent.press(screen.getByLabelText('Open the letter'));
    await waitFor(() => expect(reader).toHaveBeenLastCalledWith('test-token', expect.anything(), 'abcd'));
    expect(await screen.findByDisplayValue('30000')).toBeTruthy();
    expect(screen.queryByPlaceholderText('File password')).toBeNull();
  });

  it('leaves the form usable when the file is not an EMI letter', async () => {
    jest
      .spyOn(emiLetter, 'readEMILetter')
      .mockRejectedValue(new EMIPlanApiError('Not an EMI letter.', 422, 'not_an_emi_letter'));
    const onSubmit = await renderForm();
    await pickPDF();
    expect(await screen.findByText('Not an EMI letter.')).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('iPhone 17'), 'Fridge');
    await fireEvent.changeText(screen.getByPlaceholderText('60,000'), '24000');
    await fireEvent.press(screen.getByText('Create plan'));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('schedule');
  });
});

describe('the letter on an EMI already there', () => {
  const plan = { id: 7, title: 'iPhone', tenure_months: 3, status: 'active' } as EMIPlan;
  const renderSheet = async () => {
    const onSaved = jest.fn();
    await render(<EMILetterSheet plan={plan} visible readCredits={25} onClose={jest.fn()} onSaved={onSaved} />);
    await pickPDF();
    return onSaved;
  };

  it('keeps it without reading it', async () => {
    const reader = jest.spyOn(emiLetter, 'readEMILetter');
    jest.spyOn(emiLetter, 'uploadEMILetter').mockResolvedValue(['/uploads/a.pdf']);
    const add = jest.spyOn(emiLetter, 'addEMIPlanLetter').mockResolvedValue(plan);
    const onSaved = await renderSheet();
    await fireEvent.press(await screen.findByText('Only keep the letter'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(add).toHaveBeenCalledWith('test-token', 7, ['/uploads/a.pdf'], undefined);
    expect(reader).not.toHaveBeenCalled();
  });

  it('matches the months to it, unless it is for another length', async () => {
    jest.spyOn(emiLetter, 'readEMILetter').mockResolvedValue(read({ tenure_months: 6 }));
    await renderSheet();
    await fireEvent.press(await screen.findByText('Read it and match the months · 25 credits'));
    expect(await screen.findByText(/set up for 3 months/)).toBeTruthy();
    expect(screen.queryByText('Update the months')).toBeNull();
  });
});

describe('the pieces', () => {
  it('uploads each page once, however often the save is tried', async () => {
    const upload = jest
      .spyOn(uploads, 'uploadAttachment')
      .mockResolvedValueOnce('/uploads/1.jpg')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('/uploads/2.jpg');
    const source = {
      kind: 'screenshots' as const,
      files: [
        { uri: 'file:///1.jpg', name: '1.jpg' },
        { uri: 'file:///2.jpg', name: '2.jpg' },
      ],
    };
    await expect(emiLetter.uploadEMILetter('t', source)).rejects.toThrow('offline');
    await expect(emiLetter.uploadEMILetter('t', source)).resolves.toEqual(['/uploads/1.jpg', '/uploads/2.jpg']);
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it('knows a plain plan from one whose months differ', () => {
    expect(emiMonthsVary([{ amount: 5000 }, { amount: 5000 }, { amount: 5003 }])).toBe(false);
    expect(emiMonthsVary([{ amount: 5000 }, { amount: 4950 }, { amount: 4900 }])).toBe(true);
    expect(emiMonthsVary([{ amount: 5000, charges_part: 50 }])).toBe(true);
    expect(letterTerms(read(), { includeFee: false })).not.toHaveProperty('fee_with_gst');
  });

  it('says which of the two a friend’s amount is, only when months differ', () => {
    const draft = { ...emptyPayerDraft(), friendId: 4 };
    expect(payerInputFromDraft(draft)).toEqual({ friend_id: 4 });
    expect(payerInputFromDraft({ ...draft, monthlyAmount: '5000' }, { monthsVary: true })).toEqual({
      friend_id: 4,
      follow_card: false,
      monthly_amount: 5000,
    });
    expect(
      payerDraftFrom({ friend_id: 4, friend_name: 'R', monthly_amount: 5000, follow_card: true, first_month_extra: 0 } as EMIPlanPayer)
        .monthlyAmount
    ).toBe('');
  });
});

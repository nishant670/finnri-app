import { fireEvent, render } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';

import { StatementFormSheet } from '@/components/statements/StatementFormSheet';
import type { Account } from '@/lib/accounts';
import { StatementApiError, type StatementRead } from '@/lib/statements';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const picker = DocumentPicker as jest.Mocked<typeof DocumentPicker>;

const card = {
  id: 7,
  type: 'credit_card',
  name: 'HDFC Regalia',
  color: '#000000',
  statement_day: 5,
  due_day: 25,
} as Account;

const renderSheet = (props: Partial<React.ComponentProps<typeof StatementFormSheet>> = {}) =>
  render(
    <StatementFormSheet
      visible
      card={card}
      submitting={false}
      error={null}
      onClose={jest.fn()}
      onSubmit={jest.fn()}
      {...props}
    />
  );

describe('Uploading a statement from the Add statement sheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('keeps the title and the button in place while the fields scroll', async () => {
    const { findByTestId, getAllByText, getByLabelText, getByText } = await renderSheet();
    const inFields = (node: { parent: unknown } | null) => {
      for (let at = node; at; at = at.parent as typeof node) {
        if ((at as { props?: { testID?: string } }).props?.testID === 'statement-fields') return true;
      }
      return false;
    };
    await findByTestId('statement-fields');
    expect(inFields(getByText('Total due'))).toBe(true);
    expect(inFields(getByLabelText('Close'))).toBe(false);
    expect(getAllByText('Add statement').map(inFields)).toEqual([false, false]);
  });

  it('reads the picked PDF, fills the bill in, and sends the read along', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/sept.pdf', name: 'sept.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const read: StatementRead = {
      summary: {
        statement_date: '2026-09-05',
        due_date: '2026-09-25',
        total_due: 12400,
        minimum_due: 620,
      },
      lines: [],
      card_updates: [],
      warnings: [],
      source: 'pdf',
    };
    const onReadSource = jest.fn().mockResolvedValue(read);
    const onSubmit = jest.fn();
    const { findByTestId, findByText, findByDisplayValue } = await renderSheet({
      onSubmit,
      onReadSource,
    });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));

    await findByDisplayValue('12400');
    await findByDisplayValue('620');
    await findByText(/Filled in the total, minimum due, statement date, due date/);
    expect(onReadSource).toHaveBeenCalledWith(
      { kind: 'pdf', uri: 'file:///cache/sept.pdf', name: 'sept.pdf' },
      undefined
    );

    await fireEvent.press(await findByText('Add & check statement'));
    expect(onSubmit).toHaveBeenCalledWith(
      {
        statement_date: '2026-09-05',
        due_date: '2026-09-25',
        total_due: 12400,
        minimum_due: 620,
      },
      read
    );
  });

  describe('checking the date against the rows', () => {
    const pickPDF = () =>
      picker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///cache/nov.pdf', name: 'nov.pdf', lastModified: 0 }],
      } as DocumentPicker.DocumentPickerResult);

    const rowOn = (date: string) => ({
      date,
      description: 'SWIGGY',
      amount: 100,
      type: 'expense' as const,
    });

    const baseRead: StatementRead = {
      summary: {
        statement_date: '2026-11-05',
        cycle_start: '2026-10-06',
        due_date: '2026-11-25',
        total_due: 2377,
      },
      lines: [rowOn('2026-11-02')],
      card_updates: [],
      warnings: [],
      source: 'pdf',
    };

    it('sends the printed period with the date it came with', async () => {
      pickPDF();
      const onSubmit = jest.fn();
      const { findByTestId, findByText } = await renderSheet({
        onSubmit,
        onReadSource: jest.fn().mockResolvedValue(baseRead),
      });

      await fireEvent.press(await findByTestId('statement-upload-pdf'));
      await fireEvent.press(await findByText('Add & check statement'));

      expect(onSubmit.mock.calls[0][0]).toMatchObject({
        statement_date: '2026-11-05',
        cycle_start: '2026-10-06',
      });
    });

    it('refuses a date a row disproves until the user keeps it', async () => {
      pickPDF();
      const read = { ...baseRead, lines: [rowOn('2026-11-12')] };
      const onSubmit = jest.fn();
      const { findByTestId, findByText, queryByText } = await renderSheet({
        onSubmit,
        onReadSource: jest.fn().mockResolvedValue(read),
      });

      await fireEvent.press(await findByTestId('statement-upload-pdf'));
      await findByText(/has a transaction on 12 Nov 2026/);
      await fireEvent.press(await findByText('Add & check statement'));
      expect(onSubmit).not.toHaveBeenCalled();

      await fireEvent.press(await findByTestId('statement-keep-date'));
      expect(queryByText(/has a transaction on 12 Nov 2026/)).toBeNull();
      await fireEvent.press(await findByText('Add & check statement'));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
  });

  it('asks for the PDF password in the sheet and retries with it', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/locked.pdf', name: 'locked.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const onReadSource = jest
      .fn()
      .mockRejectedValueOnce(new StatementApiError('locked', 422, 'statement_password_required'))
      .mockResolvedValueOnce({
        summary: { total_due: 900 },
        lines: [],
        card_updates: [],
        warnings: [],
        source: 'pdf',
      });
    const { findByTestId, findByPlaceholderText, findByText, findByDisplayValue } =
      await renderSheet({ onReadSource });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));
    await findByTestId('statement-password');
    await fireEvent.changeText(await findByPlaceholderText('Statement password'), 'pw123');
    await fireEvent.press(await findByText('Open'));

    await findByDisplayValue('900');
    expect(onReadSource).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'pdf' }),
      'pw123'
    );
  });

  it('shows a different-card warning from the read', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/other.pdf', name: 'other.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const onReadSource = jest.fn().mockResolvedValue({
      summary: {},
      lines: [],
      card_updates: [],
      warnings: ['This statement is for a card ending 1111, but this card ends 4321.'],
      source: 'pdf',
    });
    const { findByTestId, findByText } = await renderSheet({ onReadSource });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));

    await findByTestId('statement-read-warning');
    await findByText(/card ending 1111/);
  });

  it('refuses more screenshots than the server reads at once', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: Array.from({ length: 9 }, (_, index) => ({
        uri: `file:///cache/${index}.png`,
        name: `${index}.png`,
        lastModified: 0,
      })),
    } as DocumentPicker.DocumentPickerResult);
    const { findByTestId, findByText, queryByTestId } = await renderSheet({
      onReadSource: jest.fn(),
    });

    await fireEvent.press(await findByTestId('statement-upload-screenshots'));

    await findByText(/up to 8 screenshots/);
    expect(queryByTestId('statement-upload-picked')).toBeNull();
  });

  it('explains the plan instead of opening the picker when screenshots are locked', async () => {
    const onSeePlans = jest.fn();
    const { findByTestId, findByText } = await renderSheet({
      screenshotsLocked: true,
      onSeePlans,
      onReadSource: jest.fn(),
    });

    await fireEvent.press(await findByTestId('statement-upload-screenshots'));

    await findByTestId('statement-screenshots-locked');
    expect(picker.getDocumentAsync).not.toHaveBeenCalled();
    await fireEvent.press(await findByText('See plans'));
    expect(onSeePlans).toHaveBeenCalled();
  });

  it('says when the PDF gave the bill but no transactions, and what it cost', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/oct.pdf', name: 'oct.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const onReadSource = jest.fn().mockResolvedValue({
      summary: { total_due: 7340 },
      lines: [],
      card_updates: [],
      warnings: [],
      source: 'pdf',
      credits_charged: 50,
    } satisfies StatementRead);
    const { findByTestId, findByText } = await renderSheet({ onReadSource });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));

    await findByText(/No transactions could be read from this file\. .*Used 50 AI credits\./);
  });

  it('counts the rows it read and promises only the missing ones', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/oct.pdf', name: 'oct.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const onReadSource = jest.fn().mockResolvedValue({
      summary: {},
      lines: [
        { date: '2026-10-12', description: 'AMAZON PAY', amount: 1250, type: 'expense' },
        { date: '2026-10-14', description: 'UBER', amount: 340.5, type: 'expense' },
      ],
      card_updates: [],
      warnings: [],
      source: 'pdf',
    } as StatementRead);
    const { findByTestId, findByText } = await renderSheet({ onReadSource });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));

    await findByText(/Found 2 transactions; after saving, Finnri adds only the ones you haven't logged\./);
  });

  it('shows the price of each read before anything is picked', async () => {
    const { findByText } = await renderSheet({
      onReadSource: jest.fn(),
      prices: { pdf: 50, screenshots: 100 },
    });

    await findByText(/read by an AI service \(PDF 50 credits, screenshots 100\)/);
  });

  it('offers plans when a PDF read is refused for credits', async () => {
    picker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/oct.pdf', name: 'oct.pdf', lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    const onSeePlans = jest.fn();
    const onReadSource = jest
      .fn()
      .mockRejectedValue(new StatementApiError('', 402, 'insufficient_ai_credits'));
    const { findByTestId, findByText } = await renderSheet({ onReadSource, onSeePlans });

    await fireEvent.press(await findByTestId('statement-upload-pdf'));

    await findByText("You don't have enough AI credits left to read this statement.");
    await fireEvent.press(await findByTestId('statement-credits-see-plans'));
    expect(onSeePlans).toHaveBeenCalled();
  });

  it('does not offer an upload when editing a bill', async () => {
    const { queryByTestId } = await renderSheet({
      initial: {
        statement_date: '2026-09-05',
        due_date: '2026-09-25',
        total_due: 1000,
        minimum_due: 50,
      },
    });
    expect(queryByTestId('statement-upload-pdf')).toBeNull();
  });
});

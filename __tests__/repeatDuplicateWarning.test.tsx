/**
 * "Repeat for today" asks about a likely duplicate, like any other new entry.
 *
 * The repeat sheet was built before "Similar transaction found" existed and
 * never passed the question on, so repeating something already logged today
 * saved a second copy without a word (27 Dec 2026 walk).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import TransactionDetailsScreen from '@/app/entry/[id]';
import * as accounts from '@/lib/accounts';
import * as entries from '@/lib/entries';
import * as notifications from '@/lib/notifications';
import * as splits from '@/lib/splits';
import * as subscriptions from '@/lib/subscriptions';
import * as composer from '@/lib/transaction-composer';
import type { Transaction } from '@/types/transaction';

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, setParams: jest.fn() };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    Stack: { Screen: () => null },
    useRouter: () => mockRouter,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useLocalSearchParams: () => ({ id: '5' }),
    // The push has landed: `transitionEnd` is reported at once.
    useNavigation: () => ({
      isFocused: () => true,
      addListener: (_: string, listener: () => void) => {
        listener();
        return () => undefined;
      },
    }),
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));
const mockDialog = { confirm: jest.fn(), alert: jest.fn(), choose: jest.fn() };
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => mockDialog,
  useOptionalAppDialog: () => mockDialog,
}));
jest.mock('@/components/transactions/TransactionDeleteProvider', () => ({
  useTransactionDelete: () => ({ requestDelete: jest.fn() }),
}));
jest.mock('@/hooks/use-budget-alert', () => ({ useBudgetAlert: () => jest.fn() }));

/** The sheet, reduced to "Save what it was opened with". */
const mockSheet: { error: unknown } = { error: null };
jest.mock('@/components/transactions/TransactionFormModal', () => {
  const rn = jest.requireActual('react-native');
  const react = jest.requireActual('react');
  return {
    TransactionFormModal: ({ visible, heading, initialData, onSave }: any) =>
      visible && heading === 'Repeat transaction'
        ? react.createElement(
            rn.Pressable,
            {
              testID: 'repeat-save',
              onPress: async () => {
                try {
                  await onSave(initialData);
                } catch (error) {
                  mockSheet.error = error;
                }
              },
            },
            react.createElement(rn.Text, null, 'save repeat')
          )
        : null,
  };
});

const chai = {
  id: 5,
  title: 'Chai',
  amount: 20,
  type: 'expense',
  category: 'Food & Drinks',
  mode: 'Cash',
  merchant: '',
  note: '',
  tag: 'General',
  date: new Date().toISOString(),
  currency: 'INR',
};
const logged = { id: '5', name: 'Chai', amount: -20, dateLabel: 'Today' } as unknown as Transaction;

describe('"Repeat for today" and a likely duplicate', () => {
  let save: jest.SpyInstance;

  beforeEach(() => {
    mockSheet.error = null;
    jest.spyOn(entries, 'fetchEntry').mockResolvedValue(chai as never);
    jest.spyOn(accounts, 'fetchAccounts').mockResolvedValue([]);
    jest.spyOn(splits, 'fetchSplitBills').mockResolvedValue([]);
    jest.spyOn(splits, 'fetchSplitFriends').mockResolvedValue([]);
    jest.spyOn(splits, 'fetchSplitGroups').mockResolvedValue([]);
    jest.spyOn(subscriptions, 'fetchSubscriptions').mockResolvedValue([]);
    jest.spyOn(notifications, 'fetchUnreadBudgetNotificationIds').mockResolvedValue(new Set<number>());
    // The real save looks the day up and, on a match, asks whoever it was given.
    save = jest.spyOn(composer, 'saveNewTransaction').mockImplementation((async (options: {
      confirmDuplicate?: (match: Transaction) => Promise<boolean>;
    }) => {
      if (options.confirmDuplicate && !(await options.confirmDuplicate(logged))) {
        throw new composer.DuplicateSaveCancelled();
      }
      return { convertedToEMI: false };
    }) as never);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    mockDialog.confirm.mockReset();
    mockRouter.back.mockClear();
  });

  const repeatAndSave = async () => {
    await render(<TransactionDetailsScreen />);
    const repeat = await screen.findByTestId('entry-repeat-button');
    await waitFor(() => expect(repeat.props.accessibilityState?.disabled).not.toBe(true));
    await fireEvent.press(repeat);
    await fireEvent.press(await screen.findByTestId('repeat-save'));
  };

  it('asks "Similar transaction found", and "Go back" saves nothing and stays put', async () => {
    mockDialog.confirm.mockResolvedValue(false);
    await repeatAndSave();

    await waitFor(() => expect(mockDialog.confirm).toHaveBeenCalledTimes(1));
    expect(mockDialog.confirm.mock.calls[0][0]).toMatchObject({
      title: 'Similar transaction found',
      confirmLabel: 'Save anyway',
      cancelLabel: 'Go back',
      tone: 'warning',
    });
    expect(save).toHaveBeenCalledTimes(1);
    // The form swallows this one and stays open; the screen does not leave.
    await waitFor(() => expect(mockSheet.error).toBeInstanceOf(composer.DuplicateSaveCancelled));
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('"Save anyway" saves the repeat and goes back to the list', async () => {
    mockDialog.confirm.mockResolvedValue(true);
    await repeatAndSave();

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(mockDialog.confirm).toHaveBeenCalledTimes(1);
    expect(mockSheet.error).toBeNull();
  });
});

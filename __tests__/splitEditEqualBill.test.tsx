import { fireEvent, render, waitFor } from '@testing-library/react-native';

import SplitScreen from '@/components/split/SplitScreen';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useScrollToTop: jest.fn(),
    useLocalSearchParams: () => ({}),
    router: { push: jest.fn(), back: jest.fn() },
  };
});

/*
 * The real sheet is covered by its own suites (splitExpenseComposer,
 * splitShareEntry). Under the whole Splits screen it does not render in jest,
 * so a stand-in keeps what this suite is about: the allocation the Splits
 * screen builds for the sheet's Split row, choice screen and Save.
 */
jest.mock('@/components/transactions/TransactionFormModal', () => {
  const { useState } = jest.requireActual('react');
  const { Pressable, Text, TextInput, View } = jest.requireActual('react-native');
  type MockSheetProps = {
    visible: boolean;
    initialData: Record<string, unknown>;
    onDraftChange?: (form: Record<string, unknown>) => void;
    onSave: (form: Record<string, unknown>) => Promise<void>;
    splitContext?: { fields: unknown; overlay?: unknown };
  };
  // Mounted on open, so the amount starts from the expense being edited.
  const OpenSheet = ({ initialData, onDraftChange, onSave, splitContext }: MockSheetProps) => {
    const [error, setError] = useState(null as string | null);
    const [amount, setAmount] = useState(String(initialData.amount ?? ''));
    return (
      <View>
        <TextInput
          testID="entry-amount-input"
          value={amount}
          onChangeText={(next: string) => {
            setAmount(next);
            onDraftChange?.({ ...initialData, amount: next });
          }}
        />
        {splitContext?.fields}
        {splitContext?.overlay}
        {error ? <Text>{error}</Text> : null}
        <Pressable
          testID="entry-save-button"
          onPress={() =>
            onSave({ ...initialData, amount }).catch((caught: Error) => setError(caught.message))
          }
        />
      </View>
    );
  };
  return {
    TransactionFormModal: (props: MockSheetProps) => (props.visible ? <OpenSheet {...props} /> : null),
  };
});

jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: Object.assign(
    () => ({ token: 'session', user: { id: 1, uuid: 'u', username: 'Me', is_guest: false } }),
    { getState: () => ({ token: 'session' }) }
  ),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asha = { id: 7, name: 'Asha', created_at: '2026-07-01T00:00:00Z' };
const ravi = { id: 8, name: 'Ravi', created_at: '2026-07-01T00:00:00Z' };
const meera = { id: 11, name: 'Meera', created_at: '2026-07-02T00:00:00Z' };
const group = {
  id: 3,
  user_id: 1,
  name: 'Goa',
  kind: 'trip',
  archived: false,
  viewer_role: 'owner',
  viewer_can_manage: true,
  viewer_net_balance: 225,
  members: [
    { id: 30, user_id: 1, group_id: 3, friend_id: 7, friend: asha },
    { id: 31, user_id: 1, group_id: 3, friend_id: 8, friend: ravi },
    { id: 32, user_id: 1, group_id: 3, friend_id: 11, friend: meera },
  ],
};

const participant = (id: number, friendId: number, share: number) => ({
  id,
  user_id: 1,
  bill_id: 50,
  friend_id: friendId,
  share_amount: share,
  direction: 'friend_owes_user',
});

/** ₹300 paid by the user and split four ways: ₹75 each. */
const dinner = {
  id: 50,
  user_id: 1,
  group_id: 3,
  title: 'Dinner',
  total_amount: 300,
  currency: 'INR',
  date: '2026-12-10',
  mode: 'UPI',
  category: 'Food & Drinks',
  viewer_can_edit: true,
  participants: [participant(1, 7, 75), participant(2, 8, 75), participant(3, 11, 75)],
};

const serve = (bill: typeof dinner) => {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/split/bills/50' && init?.method === 'PUT') {
      return json({ ...bill, ...JSON.parse(String(init.body)) });
    }
    if (url.pathname === '/v1/split/bills') return json([bill]);
    if (url.pathname === '/v1/split/friends') return json([asha, ravi, meera]);
    if (url.pathname === '/v1/split/groups') return json([group]);
    if (url.pathname === '/v1/split/balances') return json([]);
    if (url.pathname === '/v1/split/activity') return json({ items: [], total: 0 });
    if (url.pathname === '/v1/split/settlements/pending') return json({ settlements: [] });
    if (url.pathname === '/v1/notifications') return json({ notifications: [], total: 0 });
    return json([]);
  }) as unknown as typeof fetch;
};

const billPuts = () =>
  (global.fetch as jest.Mock).mock.calls
    .filter(
      ([input, init]) =>
        new URL(String(input)).pathname === '/v1/split/bills/50' && init?.method === 'PUT'
    )
    .map(([, init]) => JSON.parse(String(init?.body)));

const openEditor = async () => {
  const screen = await render(
    <AppDialogProvider>
      <SplitScreen />
    </AppDialogProvider>
  );
  await fireEvent.press(await screen.findByLabelText('Open Goa'));
  await fireEvent.press(await screen.findByText('Dinner'));
  await fireEvent.press(await screen.findByLabelText('Edit expense'));
  await screen.findByTestId('entry-amount-input');
  return screen;
};

describe('editing a split expense', () => {
  it('reopens an equal split as equal and divides a new total again', async () => {
    serve(dinner);
    const screen = await openEditor();

    expect(screen.getByLabelText('Change split. Paid by you and split equally.')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '400');
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(billPuts()).toHaveLength(1));
    expect(billPuts()[0]).toMatchObject({
      total_amount: 400,
      participants: expect.arrayContaining([
        { friend_id: 7, share_amount: 100, direction: 'friend_owes_user' },
        { friend_id: 8, share_amount: 100, direction: 'friend_owes_user' },
        { friend_id: 11, share_amount: 100, direction: 'friend_owes_user' },
      ]),
    });
    expect(billPuts()[0].participants).toHaveLength(3);
  });

  it('keeps an uneven split on exact amounts, which must add up to a new total', async () => {
    serve({
      ...dinner,
      participants: [participant(1, 7, 100), participant(2, 8, 50), participant(3, 11, 75)],
    });
    const screen = await openEditor();

    expect(
      screen.getByLabelText('Change split. Paid by you and split by exact amounts.')
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '400');
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    expect(await screen.findByText('Shares add up to ₹300 of ₹400.')).toBeTruthy();
    expect(billPuts()).toHaveLength(0);
  });

  it('"You paid, split equally" takes an exact-amount split back to equal', async () => {
    serve({
      ...dinner,
      participants: [participant(1, 7, 100), participant(2, 8, 50), participant(3, 11, 75)],
    });
    const screen = await openEditor();

    await fireEvent.press(screen.getByLabelText(/Change split\./));
    // On exact amounts, so the equal choice is not ticked.
    const choice = await screen.findByTestId('split-choice-self_equal');
    expect(choice.props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(choice);
    expect(
      (await screen.findByTestId('split-choice-self_equal')).props.accessibilityState
    ).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByLabelText('Save'));

    expect(
      await screen.findByLabelText('Change split. Paid by you and split equally.')
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('entry-amount-input'), '400');
    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(billPuts()).toHaveLength(1));
    const shares = billPuts()[0].participants.map(
      (row: { share_amount: number }) => row.share_amount
    );
    expect(shares).toEqual([100, 100, 100]);
  });

  it('an untouched equal split saves the shares it opened on', async () => {
    serve(dinner);
    const screen = await openEditor();

    await fireEvent.press(screen.getByTestId('entry-save-button'));

    await waitFor(() => expect(billPuts()).toHaveLength(1));
    expect(screen.queryByText(/Shares add up to/)).toBeNull();
    expect(billPuts()[0].participants).toHaveLength(3);
    expect(billPuts()[0].total_amount).toBe(300);
  });
});

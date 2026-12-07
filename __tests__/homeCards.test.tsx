import { fireEvent, render } from '@testing-library/react-native';
import { Animated as RNAnimated } from 'react-native';

import { AccountSetupNudgeCard } from '@/components/home/AccountSetupNudgeCard';
import { AutopayReviewCard } from '@/components/home/AutopayReviewCard';
import { GetStartedCard, getStartedSteps } from '@/components/home/GetStartedCard';
import { HomeRecentActivity } from '@/components/home/HomeRecentActivity';
import { PendingQuestionNotice } from '@/components/home/PendingQuestionNotice';
import { SaveConfirmationToast } from '@/components/home/SaveConfirmationToast';
import type { SubscriptionOccurrence } from '@/lib/subscriptions';
import type { Transaction } from '@/types/transaction';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  router: { push: jest.fn() },
}));

afterEach(() => jest.clearAllMocks());

const tx = (id: string, over: Partial<Transaction> = {}) =>
  ({
    id,
    name: `Item ${id}`,
    category: 'Food & Drinks',
    amount: -120,
    icon: 'food',
    section: 'Today',
    entryType: 'expense',
    mode: 'UPI',
    dateLabel: '5 October 2026',
    rawDate: '2026-10-05',
    ...over,
  }) as Transaction;

describe('HomeRecentActivity', () => {
  const setup = async (over: Partial<React.ComponentProps<typeof HomeRecentActivity>> = {}) => {
    const h = { onRetry: jest.fn() };
    const screen = await render(
      <HomeRecentActivity
        isEntriesLoading={false}
        entriesError={null}
        hasTransactions
        transactions={[tx('1'), tx('2')]}
        newTransactionId={null}
        isStealthMode={false}
        {...h}
        {...over}
      />
    );
    return { screen, ...h };
  };

  it('shows a skeleton while loading', async () => {
    const { screen } = await setup({ isEntriesLoading: true });
    expect(screen.getByTestId('home-activity-skeleton')).toBeTruthy();
  });

  it('offers a retry when the feed failed to load', async () => {
    const { screen, onRetry } = await setup({ entriesError: 'Network down' });
    expect(screen.getByText('Activity did not load')).toBeTruthy();
    expect(screen.getByText('Network down')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says where entries will show when there are none', async () => {
    const { screen } = await setup({ hasTransactions: false, transactions: [] });
    expect(screen.getByText('No activity yet')).toBeTruthy();
    expect(screen.getByText('Your entries show up here.')).toBeTruthy();
  });

  it('leaves day totals off Home: the full list carries them', async () => {
    const many = ['1', '2', '3', '4', '5', '6'].map((id) => tx(id));
    const { screen } = await setup({ transactions: many });
    expect(screen.queryByText('\u2212₹720')).toBeNull();
  });

  it('lists the five most recent rows under their section heading', async () => {
    const many = ['1', '2', '3', '4', '5', '6', '7'].map((id) => tx(id));
    const { screen } = await setup({ transactions: many });
    expect(screen.getByText('Recent activity')).toBeTruthy();
    expect(screen.getByText('Item 1')).toBeTruthy();
    expect(screen.getByText('Item 5')).toBeTruthy();
    expect(screen.queryByText('Item 6')).toBeNull();
  });

  it('opens the full list and a row’s detail', async () => {
    const { screen } = await setup();
    await fireEvent.press(screen.getByText('See all'));
    expect(mockPush).toHaveBeenCalledWith('/transactions');
    await fireEvent.press(screen.getByText('Item 1'));
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/entry/[id]',
        params: expect.objectContaining({
          id: '1',
          name: 'Item 1',
          entryType: 'expense',
          mode: 'UPI',
        }),
      })
    );
  });
});

describe('GetStartedCard (P5)', () => {
  it('counts finished steps and opens the one tapped', async () => {
    const onOpen = jest.fn();
    const steps = getStartedSteps({ hasAccount: true, hasBudget: false, hasLock: false });
    const screen = await render(<GetStartedCard steps={steps} onOpen={onOpen} />);
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    await fireEvent.press(screen.getByText('Set a monthly budget'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'budget' }));
  });
});

// Device feedback 2026-11-17: with two entries logged, the full card pushed
// Recent activity off the screen.
describe('GetStartedCard compact row', () => {
  const steps = getStartedSteps({ hasAccount: true, hasBudget: false, hasLock: false });

  it('is one row with progress, and opens the steps on a tap', async () => {
    const onOpen = jest.fn();
    const screen = await render(<GetStartedCard compact steps={steps} onOpen={onOpen} />);
    expect(screen.getByText('Finish setting up')).toBeTruthy();
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    expect(screen.queryByText('Set a monthly budget')).toBeNull();

    await fireEvent.press(screen.getByTestId('get-started-toggle'));
    await fireEvent.press(screen.getByText('Set a monthly budget'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'budget' }));

    await fireEvent.press(screen.getByTestId('get-started-toggle'));
    expect(screen.queryByText('Set a monthly budget')).toBeNull();
  });

  it('can be closed', async () => {
    const onDismiss = jest.fn();
    const screen = await render(
      <GetStartedCard compact steps={steps} onOpen={jest.fn()} onDismiss={onDismiss} />
    );
    await fireEvent.press(screen.getByTestId('get-started-dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps the full card on an empty Home, with no close button', async () => {
    const screen = await render(<GetStartedCard steps={steps} onOpen={jest.fn()} />);
    expect(screen.getByText('Get started')).toBeTruthy();
    expect(screen.getByText('Set a monthly budget')).toBeTruthy();
    expect(screen.queryByTestId('get-started-dismiss')).toBeNull();
  });
});

// Device feedback 8 Dec: one unnamed card per charge made Confirm look like a
// no-op (the next charge's identical card slid in) and Fix it lost the charge.
describe('AutopayReviewCard', () => {
  const charge = (id: number, title: string, amount: number, type = 'expense'): SubscriptionOccurrence => ({
    id,
    subscription_id: id,
    entry_id: id + 100,
    due_date: '2026-12-04',
    status: 'pending',
    entry: { id: id + 100, title, type, amount, date: '2026-12-04', account: { id: 1, name: 'SBI Bank' } },
  });
  const handlers = () => ({
    busyId: null,
    onConfirm: jest.fn(),
    onFix: jest.fn(),
    onOpen: jest.fn(),
    onConfirmAll: jest.fn(),
  });

  it('names the charge and answers that one', async () => {
    const props = handlers();
    const item = charge(1, 'Car loan EMI', 13776);
    const screen = await render(<AutopayReviewCard items={[item]} {...props} />);
    expect(screen.getByText('Autopay added a payment')).toBeTruthy();
    expect(screen.getByText('Car loan EMI')).toBeTruthy();
    expect(screen.getByText('−₹13,776')).toBeTruthy();
    expect(screen.getByText(/from SBI Bank/)).toBeTruthy();
    expect(screen.queryByText(/Confirm all/)).toBeNull();

    await fireEvent.press(screen.getByText('Confirm'));
    await fireEvent.press(screen.getByText('Fix it'));
    await fireEvent.press(screen.getByText('Car loan EMI'));
    expect(props.onConfirm).toHaveBeenCalledWith(item);
    expect(props.onFix).toHaveBeenCalledWith(item);
    expect(props.onOpen).toHaveBeenCalledWith(item);
  });

  it('lists every charge, three at a time, with Confirm all', async () => {
    const props = handlers();
    const items = [
      charge(1, 'Car loan EMI', 13776),
      charge(2, 'Netflix', 649),
      charge(3, 'Home loan EMI', 32000),
      charge(4, 'Salary', 90000, 'income'),
    ];
    const screen = await render(<AutopayReviewCard items={items} {...props} />);
    expect(screen.getByText('Autopay added 4 payments')).toBeTruthy();
    expect(screen.queryByText('Salary')).toBeNull();

    await fireEvent.press(screen.getByText('See all 4'));
    expect(screen.getByText('Salary')).toBeTruthy();
    expect(screen.getByText('+₹90,000')).toBeTruthy();

    await fireEvent.press(screen.getAllByText('Confirm')[1]);
    expect(props.onConfirm).toHaveBeenCalledWith(items[1]);
    await fireEvent.press(screen.getByText('Confirm all 4'));
    expect(props.onConfirmAll).toHaveBeenCalledTimes(1);
  });

  it('shows nothing once every charge is answered', async () => {
    const screen = await render(<AutopayReviewCard items={[]} {...handlers()} />);
    expect(screen.toJSON()).toBeNull();
  });
});

describe('AccountSetupNudgeCard', () => {
  it('shows the nudge and handles both actions', async () => {
    const onComplete = jest.fn();
    const onLater = jest.fn();
    const screen = await render(
      <AccountSetupNudgeCard
        title="Finish HDFC"
        body="Add the last 4 digits"
        onComplete={onComplete}
        onLater={onLater}
      />
    );
    expect(screen.getByText('Finish HDFC')).toBeTruthy();
    expect(screen.getByText('Add the last 4 digits')).toBeTruthy();
    await fireEvent.press(screen.getByText('Complete setup'));
    await fireEvent.press(screen.getByText('Later'));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onLater).toHaveBeenCalledTimes(1);
  });
});

describe('PendingQuestionNotice', () => {
  it('says the question is being looked up', async () => {
    const screen = await render(<PendingQuestionNotice />);
    expect(screen.getByText('Looking through your transactions…')).toBeTruthy();
  });
});

describe('SaveConfirmationToast', () => {
  it('shows the message as a polite live region', async () => {
    const screen = await render(
      <SaveConfirmationToast message="Saved with refund" anim={new RNAnimated.Value(1)} />
    );
    expect(screen.getByText('Saved with refund')).toBeTruthy();
  });
});

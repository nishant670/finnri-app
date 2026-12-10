import { fireEvent, render } from '@testing-library/react-native';
import { Animated as RNAnimated, StyleSheet } from 'react-native';

import { AccountSetupNudgeCard } from '@/components/home/AccountSetupNudgeCard';
import {
  AUTOPAY_SWIPE_COMMIT,
  AutopayReviewCard,
  autopaySwipeOutcome,
} from '@/components/home/AutopayReviewCard';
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

  it('opens the manual entry action from the empty feed', async () => {
    const onAddFirstEntry = jest.fn();
    const { screen } = await setup({ hasTransactions: false, transactions: [], onAddFirstEntry });
    await fireEvent.press(screen.getByText('Log an expense'));
    expect(onAddFirstEntry).toHaveBeenCalledTimes(1);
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

// Device feedback 8–9 Dec: one unnamed card per charge made Confirm look like
// a no-op, and a full list repeated Needs you. Home now shows one named charge
// at a time, swipeable, with the rest stacked behind it.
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
    onConfirm: jest.fn().mockResolvedValue(undefined),
    onFix: jest.fn(),
    onOpen: jest.fn(),
    onSeeAll: jest.fn(),
  });

  it('names the one charge and answers it', async () => {
    const props = handlers();
    const item = charge(1, 'Car loan EMI', 13776);
    const screen = await render(<AutopayReviewCard items={[item]} {...props} />);
    expect(screen.getByText('Autopay added this')).toBeTruthy();
    expect(screen.getByText('Car loan EMI')).toBeTruthy();
    expect(screen.getByText('−₹13,776')).toBeTruthy();
    expect(screen.getByText(/from SBI Bank/)).toBeTruthy();
    expect(screen.queryByTestId('autopay-review-see-all')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    expect(props.onConfirm).toHaveBeenCalledWith(item);
    await fireEvent.press(screen.getByRole('button', { name: 'Fix it' }));
    expect(props.onFix).toHaveBeenCalledWith(item);
    await fireEvent.press(screen.getByText('Car loan EMI'));
    expect(props.onOpen).toHaveBeenCalledWith(item);
  });

  it('shows only the top charge of many, with a way to all of them', async () => {
    const props = handlers();
    const items = [charge(1, 'Car loan EMI', 13776), charge(2, 'Netflix', 649), charge(3, 'Salary', 90000, 'income')];
    const screen = await render(<AutopayReviewCard items={items} {...props} />);
    expect(screen.getByText('Car loan EMI')).toBeTruthy();
    expect(screen.queryByText('Netflix')).toBeNull();
    expect(screen.queryByText(/Confirm all/)).toBeNull();

    await fireEvent.press(screen.getByText('1 of 3 · See all'));
    expect(props.onSeeAll).toHaveBeenCalledTimes(1);
  });

  it('brings the next charge forward once the top one is gone', async () => {
    const props = handlers();
    const items = [charge(1, 'Car loan EMI', 13776), charge(3, 'Salary', 90000, 'income')];
    const screen = await render(<AutopayReviewCard items={items} {...props} />);
    await screen.rerender(<AutopayReviewCard items={items.slice(1)} {...props} />);
    expect(screen.queryByText('Car loan EMI')).toBeNull();
    expect(screen.getByText('Income added for you')).toBeTruthy();
    expect(screen.getByText('+₹90,000')).toBeTruthy();
    expect(screen.getByText(/to SBI Bank/)).toBeTruthy();
  });

  it('offers everything on the card as screen-reader actions', async () => {
    const props = handlers();
    const items = [charge(1, 'Car loan EMI', 13776), charge(2, 'Netflix', 649)];
    const screen = await render(<AutopayReviewCard items={items} {...props} />);
    const card = screen.getByTestId('autopay-review-1');
    expect(card.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      'activate',
      'confirm',
      'fix',
      'seeAll',
    ]);
    const act = (actionName: string) => fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName } });
    await act('activate');
    await act('fix');
    await act('seeAll');
    await act('confirm');
    expect(props.onOpen).toHaveBeenCalledWith(items[0]);
    expect(props.onFix).toHaveBeenCalledWith(items[0]);
    expect(props.onSeeAll).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).toHaveBeenCalledWith(items[0]);
  });

  it('swipes right to confirm and left to fix, past a clear distance', () => {
    expect(autopaySwipeOutcome(AUTOPAY_SWIPE_COMMIT)).toBe('confirm');
    expect(autopaySwipeOutcome(-AUTOPAY_SWIPE_COMMIT)).toBe('fix');
    expect(autopaySwipeOutcome(AUTOPAY_SWIPE_COMMIT - 1)).toBeNull();
    expect(autopaySwipeOutcome(-(AUTOPAY_SWIPE_COMMIT - 1))).toBeNull();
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

  // 9 Dec: `paddingRight: undefined` on the plain toast erased px-3's right
  // padding (NativeWind merges style over className) and clipped "Saved".
  const pillStyle = (screen: { getByText: (text: string) => { parent: unknown } }, text: string) => {
    let node = screen.getByText(text) as unknown as { parent: any; props: any };
    while (node && node.props?.accessibilityLiveRegion !== 'polite') node = node.parent;
    return StyleSheet.flatten(node.props.style) as Record<string, unknown>;
  };

  it('leaves the class padding alone without an action', async () => {
    const screen = await render(<SaveConfirmationToast message="Saved" anim={new RNAnimated.Value(1)} />);
    const style = pillStyle(screen, 'Saved');
    expect('paddingRight' in style).toBe(false);
    expect('paddingVertical' in style).toBe(false);
  });

  it('keeps a long message inside the screen, wrapping instead of overflowing', async () => {
    const message = 'QA Home insurance and every other long autopay name confirmed';
    const screen = await render(<SaveConfirmationToast message={message} anim={new RNAnimated.Value(1)} />);
    const style = pillStyle(screen, message);
    expect(typeof style.maxWidth).toBe('number');
    const text = screen.getByTestId('save-toast-message');
    expect(text.props.numberOfLines).toBe(2);
    expect(StyleSheet.flatten(text.props.style)).toEqual(expect.objectContaining({ flexShrink: 1 }));
  });

  it('tightens the padding round an Undo action', async () => {
    const screen = await render(
      <SaveConfirmationToast message="3 saved" anim={new RNAnimated.Value(1)} actionLabel="Undo" onAction={jest.fn()} />
    );
    const style = pillStyle(screen, '3 saved');
    expect(style.paddingRight).toBe(4);
    expect(style.paddingVertical).toBe(2);
  });
});

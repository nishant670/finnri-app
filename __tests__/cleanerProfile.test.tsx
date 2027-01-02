import { fireEvent, render } from '@testing-library/react-native';

import ProfileScreen from '@/app/(tabs)/profile';
import BillingScreen from '@/app/billing';
import * as billing from '@/lib/billing';
import type { BillingStatus } from '@/lib/billing';
import * as firstWeek from '@/lib/first-week';

/** Cleaner screens, Profile: docs/declutter/PROPOSAL_2026-12-17.md, section 7. */

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
    useScrollToTop: () => undefined,
  };
});

let mockUser: Record<string, unknown> = {};
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: () => ({ token: 'test-token', user: mockUser, clearAuth: jest.fn(), updateUser: jest.fn() }),
}));
const mockDialog = { confirm: jest.fn(), alert: jest.fn() };
jest.mock('@/components/ui/AppDialogProvider', () => ({ useAppDialog: () => mockDialog }));

const status: BillingStatus = {
  subscription_status: 'free',
  credits: {
    total_credits_remaining: 120,
    daily_limit: 50,
    daily_credits_used: 0,
    daily_credits_remaining: 50,
    reset_at: '',
    trial_expires_at: '2099-01-01T00:00:00Z',
  },
  lifetime_eligibility: { eligible: false, paid_months_completed: 0, required_paid_months: 3 },
};
const onPass = {
  ...status,
  plan: { code: 'monthly', name: 'Monthly' },
  subscription_status: 'active',
  current_period_end: '2099-01-01T00:00:00Z',
} as BillingStatus;

beforeEach(() => {
  jest.restoreAllMocks();
  mockPush.mockReset();
  mockUser = { uuid: 'u1', username: 'asha', email: 'asha@example.com', is_guest: false };
  jest.spyOn(billing, 'fetchBillingPlans').mockResolvedValue([]);
  jest.spyOn(billing, 'fetchBillingStatus').mockResolvedValue(status);
  jest.spyOn(billing, 'fetchAIUsage').mockRejectedValue(new Error('offline'));
  jest.spyOn(firstWeek, 'fetchFirstWeek').mockResolvedValue({ active: true, off: false } as firstWeek.FirstWeek);
});

describe('Profile', () => {
  it('leaves one AI credits row, which carries the live balance', async () => {
    const ui = await render(<ProfileScreen />);
    expect(await ui.findByText('50 AI credits left today')).toBeTruthy();
    expect(ui.queryByText('What uses AI credits')).toBeNull();
    expect(ui.queryByText('AI usage history')).toBeNull();
    await fireEvent.press(ui.getByText('Plans & credits'));
    expect(mockPush).toHaveBeenCalledWith('/billing');
  });

  it('keeps every other row, and only the subtitles that explain something', async () => {
    const ui = await render(<ProfileScreen />);
    await ui.findByText('First-week tips');
    [
      'Smart Sorting',
      'Bank texts',
      'Calculators',
      'Export your data',
      'Security & privacy',
      'Help & support',
      'Feedback & ideas',
      'About Finnri',
      'Auto-apply AI category, tag and payment suggestions',
      'Paste bank alerts to log them; read free on your phone',
      'Day 1, 3 and 7 tips and your first-week recap',
    ].forEach((text) => expect(ui.getByText(text)).toBeTruthy());
    [
      'EMI and SIP',
      'All your transactions as a spreadsheet or PDF',
      'PIN lock, biometrics and stealth mode',
      'Answers, contact and what’s next',
      'Suggest features or report issues',
      'Our story and values',
    ].forEach((text) => expect(ui.queryByText(text)).toBeNull());
    expect(ui.getByRole('button', { name: 'App mood' })).toBeTruthy();
  });

  it('keeps the subtitle on a guest’s sign-in row', async () => {
    mockUser = { uuid: 'g1', is_guest: true };
    const ui = await render(<ProfileScreen />);
    expect(await ui.findByText('Keep your data safe and unlock more AI credits')).toBeTruthy();
  });

  // Visual refresh (board R35-Profile-Tab): the look moved, the actions did not.
  it('keeps Edit, the sections and Log out for someone signed in', async () => {
    const ui = await render(<ProfileScreen />);
    await ui.findByText('50 AI credits left today');
    expect(ui.getAllByRole('header').map((heading) => heading.props.children)).toEqual([
      'Profile',
      'Plan & AI',
      'App',
      'Security',
      'Support',
    ]);
    await fireEvent.press(ui.getByRole('button', { name: 'Edit profile' }));
    expect(mockPush).toHaveBeenLastCalledWith('/edit-profile');
    await fireEvent.press(ui.getByRole('button', { name: 'App mood' }));
    expect(mockPush).toHaveBeenLastCalledWith('/app-mood');
    expect(ui.getByRole('button', { name: 'Log out of Finnri' })).toBeTruthy();
    expect(ui.getByText('asha@example.com')).toBeTruthy();
    expect(ui.queryByText('Not signed in')).toBeNull();
    expect(ui.queryByText('Sign in / Create account')).toBeNull();
  });

  it('gives a guest the sign-in card with its button, and no Log out', async () => {
    mockUser = { uuid: 'g1', is_guest: true };
    const ui = await render(<ProfileScreen />);
    await ui.findByText('Sign in / Create account');
    expect(ui.getByText('Not signed in')).toBeTruthy();
    await fireEvent.press(ui.getByText('Sign in'));
    expect(mockPush).toHaveBeenLastCalledWith('/auth?mode=link');
    await fireEvent.press(ui.getByText('Sign in / Create account'));
    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(ui.getByText('Create an account before subscribing so your plan and credits stay with you.')).toBeTruthy();
    expect(ui.queryByRole('button', { name: 'Log out of Finnri' })).toBeNull();
  });
});

describe('Plans & credits', () => {
  it.each([
    ['a guest', true, status],
    ['someone without a pass', false, status],
    ['someone on a pass', false, onPass],
  ])('links to the AI prices and the usage history for %s', async (_who, isGuest, current) => {
    mockUser = { uuid: 'u1', is_guest: isGuest };
    jest.spyOn(billing, 'fetchBillingStatus').mockResolvedValue(current);
    const ui = await render(<BillingScreen />);
    await fireEvent.press(await ui.findByText('What uses AI credits'));
    expect(mockPush).toHaveBeenLastCalledWith('/ai-credits');
    await fireEvent.press(ui.getByText('AI usage'));
    expect(mockPush).toHaveBeenLastCalledWith('/ai-usage');
  });

  it('still links to both when billing does not load', async () => {
    jest.spyOn(billing, 'fetchBillingStatus').mockRejectedValue(new Error('offline'));
    const ui = await render(<BillingScreen />);
    expect(await ui.findByText('What uses AI credits')).toBeTruthy();
    expect(ui.getByText('AI usage')).toBeTruthy();
  });
});

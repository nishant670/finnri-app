import {
  creditRequestProblem,
  creditRequestSummary,
  creditRequestWaitLine,
  parseCreditAmount,
  pendingCreditRequest,
  type CreditRequest,
  type CreditRequestsState,
} from '@/lib/credit-requests';
import { notificationDestination } from '@/lib/notification-kinds';

jest.mock('expo-notifications', () => ({}));

const limits = { min_credits: 10, max_credits: 500, min_reason: 20, max_reason: 500 };
const reason = 'Scanning a month of trip bills.';

const request = (overrides: Partial<CreditRequest>): CreditRequest => ({
  id: 1,
  credits: 200,
  reason,
  status: 'pending',
  credits_granted: 0,
  reply: '',
  created_at: '2026-12-02T05:00:00Z',
  ...overrides,
});

const state = (overrides: Partial<CreditRequestsState>): CreditRequestsState => ({
  requests: [],
  can_request: true,
  ...limits,
  ...overrides,
});

describe('creditRequestProblem', () => {
  it('lets a sensible ask through', () => {
    expect(creditRequestProblem(100, reason, limits)).toBeNull();
  });

  it('names the one thing to fix', () => {
    expect(creditRequestProblem(null, reason, limits)).toBe('Pick how many credits you need');
    expect(creditRequestProblem(5, reason, limits)).toBe('Ask for 10 to 500 credits');
    expect(creditRequestProblem(900, reason, limits)).toBe('Ask for 10 to 500 credits');
    expect(creditRequestProblem(100, '  too short  ', limits)).toBe('Tell us a little more (11 more characters)');
  });
});

describe('parseCreditAmount', () => {
  it('reads whole numbers and treats empty as unchosen', () => {
    expect(parseCreditAmount('150')).toBe(150);
    expect(parseCreditAmount('1,000')).toBe(1000);
    expect(parseCreditAmount('')).toBeNull();
  });
});

describe('creditRequestSummary', () => {
  it('says what the team gave, not what was asked', () => {
    expect(creditRequestSummary(request({ status: 'approved', credits_granted: 150 })).title).toBe(
      'Approved · 150 credits added'
    );
  });

  it('shows the fixed reply on a decline', () => {
    const summary = creditRequestSummary(
      request({ status: 'declined', reply: "Sorry, we can't accept your request this time." })
    );
    expect(summary.title).toBe('Not accepted · 200 credits');
    expect(summary.detail).toBe("Sorry, we can't accept your request this time.");
  });
});

describe('creditRequestWaitLine', () => {
  it('says nothing about waiting to a guest, who needs an account instead', () => {
    expect(creditRequestWaitLine(state({ can_request: false, requires_account: true }))).toBeNull();
  });

  it('is silent while the form is open', () => {
    expect(creditRequestWaitLine(state({}))).toBeNull();
  });

  it('explains a pending request', () => {
    const pending = state({ can_request: false, requests: [request({})] });
    expect(pendingCreditRequest(pending)?.id).toBe(1);
    expect(creditRequestWaitLine(pending)).toMatch(/notification when they decide/);
  });

  it('gives the day the next ask opens', () => {
    const waiting = state({
      can_request: false,
      next_request_at: '2026-12-09T06:00:00Z',
      requests: [request({ status: 'declined' })],
    });
    expect(pendingCreditRequest(waiting)).toBeNull();
    expect(creditRequestWaitLine(waiting)).toMatch(/^You can ask again from 9 Dec/);
  });
});

describe('credit request notifications', () => {
  it('open the request screen on a decline and Billing on a gift', () => {
    expect(
      notificationDestination({ type: 'billing.credits.request_declined', action_url: '/billing/credit-request' })
    ).toBe('/credit-request');
    expect(notificationDestination({ type: 'billing.credits.gifted', action_url: '/billing' })).toBe('/billing');
  });
});

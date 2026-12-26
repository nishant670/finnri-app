import { budgetAlertDialog, budgetNearingLine } from '@/lib/notifications';

const notification = (type: string) => ({ type, title: 'Title', body: 'Body' });

describe('budgetAlertDialog', () => {
  it('treats a blown budget as a stop', () => {
    expect(budgetAlertDialog(notification('budget.exceeded')).tone).toBe('danger');
  });

  it('shows the words the server wrote', () => {
    expect(budgetAlertDialog(notification('budget.exceeded'))).toMatchObject({
      title: 'Title',
      message: 'Body',
    });
  });
});

describe('budgetNearingLine', () => {
  // The API's own sentences (`budgetAlertCopy`, finnri-api internal/http/budgets.go).
  it.each([
    [
      'Food & Drinks spending has reached ₹6,125 of your ₹7,000 monthly budget for December 2026.',
      'Food & Drinks budget: 87% used',
    ],
    [
      'Monthly spending has reached ₹1,24,500.50 of your ₹1,50,000 monthly budget for December 2026.',
      'Monthly budget: 83% used',
    ],
    [
      'Food spending has reached ₹6,999 of your ₹7,000 monthly budget for December 2026.',
      'Food budget: 99% used',
    ],
  ])('says how much is used, never the amounts', (body, line) => {
    expect(budgetNearingLine({ body })).toBe(line);
  });

  it('falls back to plain words for a sentence it cannot read', () => {
    expect(budgetNearingLine({ body: 'Something new' })).toBe('You’re close to a budget limit');
  });
});

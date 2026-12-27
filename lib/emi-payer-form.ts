import type { EMIPlanPayer, EMIPlanPayerInput } from './emi-payer';
import { toKeypadValue } from './money';
import { parseAmountInput } from './statement-dates';

/**
 * What the "Who pays this EMI?" fields hold while they are being filled in.
 *
 * Blank means "follow the card": a blank monthly amount is what the card
 * bills, and a blank day is the instalment's own day. Both are left out of
 * the request so the server's own figures apply, to the paisa.
 */
export type EMIPayerDraft = {
  friendId: number | null;
  friendName: string;
  monthlyAmount: string;
  firstMonthExtra: string;
  payByDay: string;
  /** Also charge the months the card has already billed. */
  includeBilled: boolean;
};

export const emptyPayerDraft = (): EMIPayerDraft => ({
  friendId: null,
  friendName: '',
  monthlyAmount: '',
  firstMonthExtra: '',
  payByDay: '',
  includeBilled: false,
});

/** The fields as an existing payer has them, for Change. */
export const payerDraftFrom = (payer: EMIPlanPayer): EMIPayerDraft => ({
  friendId: payer.friend_id,
  friendName: payer.friend_name,
  // Following the card is what blank means.
  monthlyAmount: payer.follow_card ? '' : toKeypadValue(payer.monthly_amount),
  firstMonthExtra: payer.first_month_extra > 0 ? toKeypadValue(payer.first_month_extra) : '',
  payByDay: payer.pay_by_day ? String(payer.pay_by_day) : '',
  includeBilled: false,
});

const parseDay = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
};

/** What stops the fields being saved, in words for under the Save button, or null. */
export const payerDraftProblem = (draft: EMIPayerDraft): string | null => {
  if (!draft.friendId) return 'Pick who is paying this EMI.';
  if (draft.monthlyAmount.trim() && parseAmountInput(draft.monthlyAmount) <= 0) {
    return 'The monthly amount has to be more than zero.';
  }
  const day = parseDay(draft.payByDay);
  if (day !== null && !(day >= 1 && day <= 31)) return 'The pay-by day has to be between 1 and 31.';
  return null;
};

/**
 * The request for these fields.
 *
 * Saving replaces all the terms at once, so a field left out goes back to the
 * card's own figure. `cardMonthlyAmount` is what the card bills, when known:
 * an amount equal to it is left out rather than sent, so a figure shown
 * rounded in the form never overrides the exact one the server holds.
 *
 * `monthsVary`: the card bills a different amount each month (GST, a fee), so
 * blank has to say "whatever each month bills" rather than one figure.
 */
export const payerInputFromDraft = (
  draft: EMIPayerDraft,
  options: { cardMonthlyAmount?: number; canIncludeBilled?: boolean; monthsVary?: boolean } = {}
): EMIPlanPayerInput | null => {
  if (!draft.friendId || payerDraftProblem(draft)) return null;
  const input: EMIPlanPayerInput = { friend_id: draft.friendId };

  const monthly = parseAmountInput(draft.monthlyAmount);
  const followsCard =
    options.cardMonthlyAmount != null && Math.abs(monthly - options.cardMonthlyAmount) < 0.005;
  if (options.monthsVary) {
    input.follow_card = !(monthly > 0);
    if (monthly > 0) input.monthly_amount = monthly;
  } else if (monthly > 0 && !followsCard) {
    input.monthly_amount = monthly;
  }

  const extra = parseAmountInput(draft.firstMonthExtra);
  if (extra > 0) input.first_month_extra = extra;

  const day = parseDay(draft.payByDay);
  if (day !== null) input.pay_by_day = day;

  if (options.canIncludeBilled && draft.includeBilled) input.include_billed = true;
  return input;
};

/** How many of a plan's instalments the card has already billed. */
export const billedInstallmentCount = (
  installments: { status: string }[] | undefined | null
): number => (installments ?? []).filter((installment) => installment.status !== 'scheduled').length;

/** "Add the 2 EMIs already billed to what Rahul owes?" */
export const includeBilledQuestion = (count: number, friendFirstName: string) =>
  count === 1
    ? `Add the 1 EMI already billed to what ${friendFirstName} owes?`
    : `Add the ${count} EMIs already billed to what ${friendFirstName} owes?`;

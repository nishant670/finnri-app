import { formatMoney } from './money';
import { sipPresets } from './sip';

/*
 * Investment estimates (Money tab audit I1, I2, decision 5).
 *
 * The expected return is pre-filled by investment type and always editable.
 * It is the user's assumption, never Finnri's advice: copy calls the result
 * an estimate, never says Finnri earns or saves anything, and names no fund.
 * The figures for mutual funds, PPF, NPS and RD are the SIP calculator's own
 * (lib/sip.ts), so the two never disagree.
 */

const preset = (id: string) => sipPresets.find((item) => item.id === id)?.expectedAnnualReturnPercent ?? null;

const DEFAULT_RETURNS: Record<string, number | null> = {
  'mutual fund sip': preset('mutual_fund'),
  ppf: preset('ppf'),
  nps: preset('nps'),
  'recurring deposit': preset('rd'),
  'epf / vpf': 8,
  'fixed deposit': 7,
  stocks: 12,
  gold: 8,
};

/** The return to pre-fill for an investment type; null when there is no sensible one. */
export const defaultExpectedReturn = (investmentType: string): number | null =>
  DEFAULT_RETURNS[investmentType.trim().toLowerCase()] ?? null;

/** Months from a YYYY-MM-DD to another, counting the month of `until`. */
export const monthsUntil = (from: string, until: string) => {
  const [fy, fm] = from.split('-').map(Number);
  const [uy, um] = until.split('-').map(Number);
  if (!fy || !fm || !uy || !um) return 0;
  return Math.max(0, (uy - fy) * 12 + (um - fm) + 1);
};

export type InvestmentEstimate = {
  /** What would have gone in by then: so far plus the payments to come. */
  putIn: number;
  /** About what it could be worth, at the assumed return. */
  value: number;
  months: number;
};

/**
 * Monthly payments from now to `until`, compounding monthly at the assumed
 * yearly return, on top of what is in so far (which grows at the same rate).
 * A yearly step-up raises the payment every twelve months. Rounded to the
 * rupee; it is an estimate and reads as one.
 */
export const estimateInvestment = ({
  soFar,
  monthly,
  annualReturnPct,
  months,
  stepUpPct = 0,
}: {
  soFar: number;
  monthly: number;
  annualReturnPct: number;
  months: number;
  stepUpPct?: number;
}): InvestmentEstimate => {
  const rate = Math.max(0, annualReturnPct) / 12 / 100;
  let value = Math.max(0, soFar);
  let putIn = Math.max(0, soFar);
  let payment = Math.max(0, monthly);
  for (let month = 1; month <= months; month += 1) {
    if (month > 1 && (month - 1) % 12 === 0) payment *= 1 + Math.max(0, stepUpPct) / 100;
    value = value * (1 + rate) + payment;
    putIn += payment;
  }
  return { putIn: Math.round(putIn), value: Math.round(value), months };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 2030" from YYYY-MM-DD. */
export const monthLabel = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  return year && month ? `${MONTHS[month - 1]} ${year}` : '';
};

/**
 * One plain line, or null when there is not enough to say anything:
 * "₹5,000 a month until Dec 2030 at 12% a year could reach about ₹4,50,000,
 * from ₹3,25,000 put in. An estimate, not a promise."
 */
export const estimateLine = ({
  today,
  soFar,
  monthly,
  annualReturnPct,
  until,
  stepUpPct = 0,
}: {
  today: string;
  soFar: number;
  monthly: number;
  annualReturnPct: number | null;
  until: string;
  stepUpPct?: number;
}) => {
  if (annualReturnPct === null || !Number.isFinite(annualReturnPct) || !until || monthly <= 0) return null;
  const months = monthsUntil(today, until);
  if (months <= 0) return null;
  const estimate = estimateInvestment({ soFar, monthly, annualReturnPct, months, stepUpPct });
  const rate = Number.isInteger(annualReturnPct) ? String(annualReturnPct) : annualReturnPct.toFixed(1);
  return (
    `${formatMoney(monthly)} a month until ${monthLabel(until)} at ${rate}% a year could reach about ` +
    `${formatMoney(estimate.value)}, from ${formatMoney(estimate.putIn)} put in. An estimate, not a promise.`
  );
};

/** "₹65,000 put in so far · 7 of 10 paid": what the list row says. */
export const investedLine = (investedSoFar?: number, confirmed?: number, scheduled?: number) => {
  if (!investedSoFar) return null;
  const paid = scheduled && scheduled > 0 ? ` · ${Math.min(confirmed ?? 0, scheduled)} of ${scheduled} paid` : '';
  return `${formatMoney(investedSoFar)} put in so far${paid}`;
};

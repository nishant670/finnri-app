import { create } from 'zustand';

import {
  cutsToRequest,
  fetchAfford,
  pauseFor,
  pauseKey,
  type AffordBaselineInput,
  type AffordItem,
  type AffordPause,
  type AffordPay,
  type AffordRequest,
  type AffordResult,
} from '@/lib/afford';
import { ApiError, getFriendlyErrorMessage } from '@/lib/api-error';

/**
 * One purchase check, shared by the four screens of `app/plan-purchase/`.
 * Not persisted: a check is stateless on the server in Phase 1, and so here.
 *
 * Every change (a cut, a start month, a pause, a month left out) re-posts
 * the whole request, so the server stays the one source of the maths.
 */
type AffordState = {
  item: AffordItem | null;
  pay: AffordPay | null;
  cuts: Record<string, number>;
  /** Subscriptions dropped on step 1, by id. */
  drops: number[];
  pauses: AffordPause[];
  startOverride: string | null;
  baseline: AffordBaselineInput;
  result: AffordResult | null;
  /**
   * The gap with no cuts and no pauses, for the gap meter's scale. Cleared
   * when the start month or the baseline changes, since the gap they give
   * is a different one.
   */
  firstGap: number | null;
  /** "Add the EMI" saved a recurring loan for this check. */
  emiAdded: boolean;
  loading: boolean;
  error: string | null;
  begin: (item: AffordItem, pay: AffordPay) => void;
  setCut: (category: string, amount: number) => void;
  setDrop: (subscriptionId: number, on: boolean) => void;
  setStartOverride: (month: string | null) => void;
  setPause: (pause: AffordPause, on: boolean) => void;
  setBaseline: (patch: Partial<AffordBaselineInput>) => void;
  reset: () => void;
};

const emptyBaseline = (): AffordBaselineInput => ({
  exclude_months: [],
  include_months: [],
  income_override: null,
});

const blank = {
  item: null,
  pay: null,
  cuts: {},
  drops: [],
  pauses: [],
  startOverride: null,
  baseline: emptyBaseline(),
  result: null,
  firstGap: null,
  emiAdded: false,
  loading: false,
  error: null,
};

let timer: ReturnType<typeof setTimeout> | null = null;
let sequence = 0;
/** Moves on a new check or a sign-out, never on a re-post. */
let epoch = 0;
/** The start month of the last request the server accepted. */
let acceptedStart: string | null = null;

/** Nothing in flight may land after a new check or a sign-out. */
const dropPending = () => {
  if (timer) clearTimeout(timer);
  timer = null;
  sequence += 1;
  epoch += 1;
  acceptedStart = null;
};

export const useAffordStore = create<AffordState>((set) => ({
  ...blank,
  begin: (item, pay) => {
    dropPending();
    set({ ...blank, baseline: emptyBaseline(), item, pay });
  },
  setCut: (category, amount) =>
    set((state) => {
      const cuts = { ...state.cuts };
      if (amount > 0) cuts[category] = Math.round(amount);
      else delete cuts[category];
      return { cuts };
    }),
  setDrop: (subscriptionId, on) =>
    set((state) => {
      const rest = state.drops.filter((id) => id !== subscriptionId);
      return { drops: on ? [...rest, subscriptionId] : rest };
    }),
  setStartOverride: (startOverride) => set({ startOverride, firstGap: null }),
  setPause: (pause, on) =>
    set((state) => {
      const key = pauseKey(pause);
      const rest = state.pauses.filter((item) => pauseKey(item) !== key);
      return { pauses: on ? [...rest, pause] : rest };
    }),
  setBaseline: (patch) =>
    set((state) => ({ baseline: { ...state.baseline, ...patch }, firstGap: null })),
  reset: () => {
    dropPending();
    set({ ...blank, baseline: emptyBaseline() });
  },
}));

/** The recurring form opened from "Add the EMI" saved the loan. */
export const markAffordEmiAdded = () => {
  if (useAffordStore.getState().item) useAffordStore.setState({ emiAdded: true });
};

/** Clears the check; signing out or switching account calls it. */
export const resetAffordCheck = () => useAffordStore.getState().reset();

/** The request the current state makes; null before screen A is done. */
export const affordRequestFrom = (
  state: Pick<
    AffordState,
    'item' | 'pay' | 'cuts' | 'drops' | 'pauses' | 'startOverride' | 'baseline'
  >
): AffordRequest | null => {
  if (!state.item || !state.pay) return null;
  return {
    item: state.item,
    pay: state.pay,
    baseline: state.baseline,
    cuts: cutsToRequest(state.cuts, state.drops),
    pauses: state.pauses,
    ...(state.startOverride ? { start_override: state.startOverride } : {}),
  };
};

/**
 * The pauses an answer still allows. A pause is the last option only while
 * the plan is still short after cuts (A4): once it is not, every pause goes,
 * and a pause for something no longer offered goes too (the server refuses
 * a pause that names nothing pausable).
 */
export const pausesStillOffered = (pauses: AffordPause[], result: AffordResult) => {
  if (!result.ladder.last_option.needed) return [];
  const offered = new Set(
    result.ladder.last_option.items.map((item) => pauseKey(pauseFor(item, 1)))
  );
  return pauses.filter((pause) => offered.has(pauseKey(pause)));
};

/**
 * Posts the current request. `debounceMs` folds a run of cut taps into one
 * post; only the latest answer is ever written, so a slow early reply never
 * lands over a later one.
 */
export const runAffordCheck = (token: string | null | undefined, debounceMs = 0) => {
  if (timer) clearTimeout(timer);
  timer = null;
  const go = async () => {
    const body = affordRequestFrom(useAffordStore.getState());
    if (!token || !body) return;
    const mine = ++sequence;
    useAffordStore.setState({ loading: true, error: null });
    try {
      const result = await fetchAfford(token, body);
      if (mine !== sequence) return;
      acceptedStart = body.start_override ?? null;
      const state = useAffordStore.getState();
      const kept = pausesStillOffered(state.pauses, result);
      const plain = body.cuts.length === 0 && body.pauses.length === 0;
      useAffordStore.setState({
        result,
        loading: false,
        ...(state.firstGap === null && plain ? { firstGap: result.verdict.gap } : {}),
      });
      if (kept.length !== state.pauses.length) {
        // The plan no longer needs (or offers) a pause: drop it and ask again,
        // so nothing says "Investing paused" on a plan that fits without it.
        useAffordStore.setState({ pauses: kept });
        void go();
        return;
      }
      if (state.firstGap === null && !plain) void measureFirstGap(token, body);
    } catch (err) {
      if (mine !== sequence) return;
      // A start month the server refused is not kept: the next tap would
      // carry it into every post after.
      const refusedStart =
        err instanceof ApiError &&
        err.status === 422 &&
        Boolean(err.fields?.start_override) &&
        (body.start_override ?? null) !== acceptedStart;
      useAffordStore.setState({
        loading: false,
        error: getFriendlyErrorMessage(err, 'Unable to check this right now.'),
        ...(refusedStart ? { startOverride: acceptedStart } : {}),
      });
    }
  };
  if (debounceMs > 0) {
    timer = setTimeout(() => {
      timer = null;
      void go();
    }, debounceMs);
    return;
  }
  void go();
};

/** The gap meter's scale: the same request with no cuts and no pauses. */
/** One scale post at a time: taps while it is out do not send another. */
let scaling = false;

const measureFirstGap = async (token: string, body: AffordRequest) => {
  if (scaling) return;
  scaling = true;
  const mine = epoch;
  const scope = (request: AffordRequest | null) =>
    JSON.stringify([request?.start_override ?? null, request?.baseline ?? null]);
  try {
    const plain = await fetchAfford(token, { ...body, cuts: [], pauses: [] });
    const state = useAffordStore.getState();
    // Still the same check, start month and months used, and still unscaled.
    if (mine !== epoch || state.firstGap !== null) return;
    if (scope(affordRequestFrom(state)) !== scope(body)) return;
    useAffordStore.setState({ firstGap: plain.verdict.gap });
  } catch {
    // The meter falls back to the current gap; nothing to tell the user.
  } finally {
    scaling = false;
  }
};

/** How long cut taps wait for the next one before posting. */
export const CUT_DEBOUNCE_MS = 150;

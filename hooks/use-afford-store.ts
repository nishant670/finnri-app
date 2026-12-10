import { create } from 'zustand';

import {
  cutsToRequest,
  fetchAfford,
  pauseKey,
  type AffordBaselineInput,
  type AffordItem,
  type AffordPause,
  type AffordPay,
  type AffordRequest,
  type AffordResult,
} from '@/lib/afford';
import { getFriendlyErrorMessage } from '@/lib/api-error';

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
  /** The verdict before any cut, for the gap meter's scale. */
  firstGap: number | null;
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
  loading: false,
  error: null,
};

export const useAffordStore = create<AffordState>((set) => ({
  ...blank,
  begin: (item, pay) => set({ ...blank, baseline: emptyBaseline(), item, pay }),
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
  setStartOverride: (startOverride) => set({ startOverride }),
  setPause: (pause, on) =>
    set((state) => {
      const key = pauseKey(pause);
      const rest = state.pauses.filter((item) => pauseKey(item) !== key);
      return { pauses: on ? [...rest, pause] : rest };
    }),
  setBaseline: (patch) => set((state) => ({ baseline: { ...state.baseline, ...patch } })),
  reset: () => set({ ...blank, baseline: emptyBaseline() }),
}));

/** The request the current state makes; null before screen A is done. */
export const affordRequestFrom = (
  state: Pick<AffordState, 'item' | 'pay' | 'cuts' | 'drops' | 'pauses' | 'startOverride' | 'baseline'>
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

let timer: ReturnType<typeof setTimeout> | null = null;
let sequence = 0;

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
      useAffordStore.setState((state) => ({
        result,
        loading: false,
        firstGap: state.firstGap ?? result.verdict.gap,
      }));
    } catch (err) {
      if (mine !== sequence) return;
      useAffordStore.setState({
        loading: false,
        error: getFriendlyErrorMessage(err, 'Unable to check this right now.'),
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

/** How long cut taps wait for the next one before posting. */
export const CUT_DEBOUNCE_MS = 150;

import type { LedgerAnswer } from './parse';

/**
 * An answer Home already has, on its way to Ask Finnri (cleaner screens, C5,
 * 17 Dec 2026). Home reads whatever is typed or said, and the server decides
 * whether it was a question; when the read comes back as an answer it is
 * handed over ready, so it is not asked, and paid for, twice.
 */
export type AskHandoff = { question: string; answer: LedgerAnswer };

let pending: AskHandoff | null = null;

export const putAskHandoff = (handoff: AskHandoff) => {
  pending = handoff;
};

/** The waiting answer, once. */
export const takeAskHandoff = (): AskHandoff | null => {
  const handoff = pending;
  pending = null;
  return handoff;
};

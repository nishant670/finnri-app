import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { useAuthStore } from '@/hooks/use-auth-store';
import {
  accountLinkSuggestions,
  dismissLinkPrompt,
  loadDismissedLinkPrompts,
  type AccountLinkSuggestion,
} from '@/lib/account-links';
import { fetchAccounts, normalizeAccountType, toAccountPayload, updateAccount, type Account } from '@/lib/accounts';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { haptics } from '@/lib/haptics';

export type AccountPrompts = {
  /** The first read is back, so `count` can be trusted. */
  ready: boolean;
  /** How many of the two cards show. */
  count: number;
  cardsMissingDueDate: number;
  linkSuggestion: AccountLinkSuggestion | null;
  isLinking: boolean;
  linkError: string | null;
  acceptLink: () => Promise<void>;
  declineLink: () => void;
};

export const countCardsMissingDueDate = (accounts: Account[]) =>
  accounts.filter(
    (account) =>
      normalizeAccountType(account.type) === 'credit_card' &&
      (!account.due_day || account.due_day < 1 || account.due_day > 31)
  ).length;

/**
 * The two questions the accounts themselves raise, moved here from the top of
 * Money's Accounts list (cleaner screens, 23 Dec): cards without a due date,
 * and a debit card or UPI account that is not linked to its bank account.
 * A read that fails only hides them.
 */
export function useAccountPrompts(): AccountPrompts {
  const { token } = useAuthStore();
  const [accounts, setAccounts] = useState<Account[]>([]);
  // A debit card or UPI account saved before linking existed is asked about
  // once: which bank account does it pay from? "Not now" is remembered.
  const [dismissedLinks, setDismissedLinks] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) {
        setReady(true);
        return undefined;
      }
      let active = true;
      void Promise.all([fetchAccounts(token), loadDismissedLinkPrompts()])
        .then(([items, dismissed]) => {
          if (!active) return;
          setAccounts(items);
          setDismissedLinks(dismissed);
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setReady(true);
        });
      return () => {
        active = false;
      };
    }, [token])
  );

  const cardsMissingDueDate = useMemo(() => countCardsMissingDueDate(accounts), [accounts]);
  const linkSuggestion = useMemo(
    () => accountLinkSuggestions(accounts).find(({ way }) => !dismissedLinks.includes(way.id)) ?? null,
    [accounts, dismissedLinks]
  );

  const acceptLink = async () => {
    if (!token || !linkSuggestion?.bank) return;
    setIsLinking(true);
    setLinkError(null);
    try {
      await updateAccount(token, linkSuggestion.way.id, {
        ...toAccountPayload(linkSuggestion.way),
        // A linked account holds nothing; the server keeps the bank's figure.
        balance: 0,
        linked_account_id: linkSuggestion.bank.id,
      });
    } catch (linkFailure) {
      haptics.rejected();
      setLinkError(getFriendlyErrorMessage(linkFailure, "Couldn't link it. Check your connection and try again."));
      setIsLinking(false);
      return;
    }
    haptics.saved();
    // The link is saved whether or not this read comes back, so the question goes either way.
    const linkedId = linkSuggestion.way.id;
    const bankId = linkSuggestion.bank.id;
    setAccounts((items) =>
      items.map((item) => (item.id === linkedId ? { ...item, linked_account_id: bankId } : item))
    );
    await fetchAccounts(token).then(setAccounts).catch(() => undefined);
    setIsLinking(false);
  };

  const declineLink = () => {
    if (!linkSuggestion) return;
    const accountId = linkSuggestion.way.id;
    setLinkError(null);
    setDismissedLinks((ids) => [...ids, accountId]);
    void dismissLinkPrompt(accountId);
  };

  return {
    ready,
    count: (cardsMissingDueDate > 0 ? 1 : 0) + (linkSuggestion ? 1 : 0),
    cardsMissingDueDate,
    linkSuggestion,
    isLinking,
    linkError,
    acceptLink,
    declineLink,
  };
}

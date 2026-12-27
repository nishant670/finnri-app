import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountDetailSkeleton } from '@/components/accounts/AccountSkeletons';
import { AccountDetailRow } from '@/components/accounts/AccountDetailRow';
import { AccountSectionSheet } from '@/components/accounts/AccountSectionSheet';
import { SetupChecklist } from '@/components/accounts/SetupChecklist';
import { PaymentRulesSection } from '@/components/accounts/PaymentRulesSection';
import { TransactionItem } from '@/components/home/TransactionItem';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { SettingsRow } from '@/components/profile/SettingsRow';
import { CardLimitRing } from '@/components/accounts/CardLimitRing';
import { AccountSketch } from '@/components/accounts/AccountSketch';
import { SketchCard } from '@/components/cards/SketchCard';
import { CreditUsageBar } from '@/components/accounts/CreditUsageBar';
import { AnnualFeeCard } from '@/components/accounts/AnnualFeeCard';
import { EMIPlanFormSheet, type EMIPlanLetterChoice } from '@/components/statements/EMIPlanFormSheet';
import { EMIPlansSection } from '@/components/statements/EMIPlansSection';
import { PaymentFormSheet } from '@/components/statements/PaymentFormSheet';
import { StatementDayDriftDialog } from '@/components/statements/StatementDayDriftDialog';
import { StatementFormSheet } from '@/components/statements/StatementFormSheet';
import { StatementSummaryCard } from '@/components/statements/StatementSummaryCard';
import { AccountCategoriesCard } from '@/components/accounts/AccountCategoriesCard';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { PressableView } from '@/components/ui/PressableView';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { StateView } from '@/components/ui/StateView';
import { ThemedDeleteDialog } from '@/components/ui/ThemedConfirmDialog';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import {
  getAccountTypeLabel,
  accountSketchLines,
  accountVisuals,
  annualFeeRowValue,
  artForAccount,
  cardProductSetupItem,
  formatAccountIdentifier,
  getAccountSetupItems,
  getAccountHeadline,
  getAccountVisual,
  getCardLimit,
  getCreditDueLabel,
  getCreditReminderLabel,
  getCreditUsage,
  getCurrentStatement,
  getLastActivityLabel,
  reminderRowValue,
  setupInlineField,
  usedFirstForValue,
  withSetupDetail,
  type AccountSetupItem,
} from '@/lib/account-display';
import { haptics } from '@/lib/haptics';
import { CARD_H, CARD_W, cardArtFor, cardBankName, cardNetworkLabel } from '@/lib/card-art';
import { isDrawnCard } from '@/lib/card-list';
import { fetchCardProducts } from '@/lib/card-products';
import { userDisplayName } from '@/lib/display-name';
import { formatMoney } from '@/lib/money';
import { accountShortName, describeLinkedMonth, linkedWays, paysFromAccount } from '@/lib/account-links';
import { entryMonthRange, openFilteredTransactions } from '@/lib/transaction-links';
import {
  Account,
  AccountApiError,
  deleteAccount,
  fetchAccountCategories,
  fetchAccounts,
  markCardPaidOff,
  setAccountBalance,
  type AccountCategories,
  normalizeAccountType,
  toAccountPayload,
  updateAccount,
} from '@/lib/accounts';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { refreshAfterMoneyWriteConflict } from '@/lib/idempotency-key';
import { fetchBillingStatus } from '@/lib/billing';
import { isStatementDaySuggestion } from '@/lib/statement-day-drift';
import { intakeFromRead, putStatementIntake } from '@/lib/statement-intake';
import {
  addEMIPlanLetter,
  letterIsComplete,
  uploadEMILetter,
  type EMILetterRead,
} from '@/lib/emi-letter';
import { firstName, saveEMIPlanPayer, type EMIPlanPayerInput } from '@/lib/emi-payer';
import { billedInstallmentCount, includeBilledQuestion } from '@/lib/emi-payer-form';
import { EMIPlan, EMIPlanPayload, createCardEMIPlan, fetchCardEMIPlans } from '@/lib/emi-plans';
import {
  CardStatement,
  CardStatementPayload,
  StatementDaySuggestion,
  StatementPaymentPayload,
  StatementRead,
  type StatementUploadSource,
  fetchStatement,
  readStatementFile,
  recordStatementPayment,
  reconciliationLine,
  saveCardStatement,
} from '@/lib/statements';
import { loadTransactions } from '@/lib/transactions';
import { listPaymentRules } from '@/lib/payment-rules';
import { formatRelativeDay } from '@/lib/datetime';
import {
  canMakeTransfer,
  canTransferWith,
  fetchTransfers,
  transferRowFor,
  type Transfer,
} from '@/lib/transfers';
import { ListRow } from '@/components/ui/ListRow';
import { RevealScrollView } from '@/components/ui/RevealScrollView';
import { Transaction } from '@/types/transaction';

/**
 * The line under the account's name: what tells it apart, and when it was
 * last used (boards R5-AcctCard, R5-AcctBank).
 */
const describeLastUse = (lastActivity: string | null) => {
  if (!lastActivity) return 'no transactions yet';
  // "Today", "Yesterday" and "3 days ago" sit mid-sentence; "9 Oct" keeps its capital.
  const relative = /^(Today|Yesterday|\d+ days ago)$/.test(lastActivity);
  return `last used ${relative ? lastActivity.toLowerCase() : lastActivity}`;
};

/**
 * The bill on a card that has never had one entered (board R5-AcctCard):
 * what entering it gets you, the one orange action on the page, and — when
 * the ledger shows money owed — "Mark card paid off" under a rule.
 *
 * Says what the user gets rather than what Finnri wants: without a statement
 * the card's outstanding is only as complete as what they remembered to log,
 * and the whole point of entering the bill is that the number stops being an
 * estimate.
 */
function BillCard({
  tint,
  hue,
  onAdd,
  onMarkPaidOff,
}: {
  tint: string;
  hue: string;
  onAdd: () => void;
  onMarkPaidOff?: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View style={[styles.card, styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.billBody}>
        <View style={styles.billHead}>
          <View style={[styles.tile, { backgroundColor: tint }]}>
            <MaterialCommunityIcons name="file-document-outline" size={18} color={hue} />
          </View>
          <View style={styles.flexText}>
            <ThemedText style={[styles.rowTitle, styles.strong, { color: colors.text }]}>Track your bill</ThemedText>
            <ThemedText tone="muted" style={styles.body}>
              See what is due and what you have paid.
            </ThemedText>
          </View>
        </View>
        <PrimaryButton label="Add statement" icon="plus" height={44} onPress={onAdd} style={styles.billButton} />
      </View>
      {onMarkPaidOff ? (
        <PressableView
          accessibilityRole="button"
          onPress={onMarkPaidOff}
          style={[styles.linkRow, { borderTopColor: colors.border }]}
          pressedStyle={styles.pressed}>
          <MaterialCommunityIcons name="check-circle-outline" size={20} color={colors.text} />
          <ThemedText style={[styles.linkLabel, { color: colors.text }]}>Mark card paid off</ThemedText>
          <MaterialCommunityIcons name="chevron-right" size={16} color={colors.muted} />
        </PressableView>
      ) : null}
    </View>
  );
}

/** The blocks behind the page's one-line rows, each in the same sheet. */
type AccountSection =
  | 'setup'
  | 'statements'
  | 'fee'
  | 'emis'
  | 'rules'
  | 'categories'
  | 'transfers';

/** The most transfers the page asks for, so its count stops there. */
const TRANSFERS_SHOWN = 10;

/** A section's 15/700 title, with an action on the right. */
function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.sectionHead}>
      <ThemedText accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>
        {title}
      </ThemedText>
      {action}
    </View>
  );
}

export default function AccountDetailsScreen() {
  // `add=statement` arrives from the card-added screen: open the Add
  // statement sheet as soon as the card has loaded, once.
  const { id, add } = useLocalSearchParams<{ id?: string; add?: string }>();
  const sheetBottom = useBottomInset(28);
  const accountId = Number(id);
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const { token, user } = useAuthStore();
  const { width: screenWidth } = useWindowDimensions();

  const [account, setAccount] = useState<Account | null>(null);
  // An unlinked card whose bank has catalogued cards: ask which one it is.
  const [canPickProduct, setCanPickProduct] = useState(false);
  const [activity, setActivity] = useState<Transaction[]>([]);
  // Transfers into and out of this account; null against an API without them.
  const [transfers, setTransfers] = useState<Transfer[] | null>(null);
  /** P63: this month by category, beside last month; null until loaded or unavailable. */
  const [categories, setCategories] = useState<AccountCategories | null>(null);
  /** What this account is used first for; null until loaded or unavailable. */
  const [rulePhrases, setRulePhrases] = useState<string[] | null>(null);
  const [section, setSection] = useState<AccountSection | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isActionsSheetVisible, setIsActionsSheetVisible] = useState(false);
  const [isDeleteDialogVisible, setIsDeleteDialogVisible] = useState(false);
  const [isPaidOffDialogVisible, setIsPaidOffDialogVisible] = useState(false);
  const [paidOffError, setPaidOffError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);

  // The account list carries the bill, but not its reconciliation — that is
  // computed per statement on the detail endpoint. Fetched separately so the
  // card can say what it cannot account for.
  const [statement, setStatement] = useState<CardStatement | null>(null);
  const [isStatementSheetVisible, setIsStatementSheetVisible] = useState(false);
  const [isPaymentSheetVisible, setIsPaymentSheetVisible] = useState(false);
  const [isSubmittingStatement, setIsSubmittingStatement] = useState(false);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [daySuggestion, setDaySuggestion] = useState<StatementDaySuggestion | null>(null);
  const [emiPlans, setEmiPlans] = useState<EMIPlan[]>([]);
  const [isEmiSheetVisible, setIsEmiSheetVisible] = useState(false);
  const dialog = useAppDialog();

  /*
   * Statement screenshots are a paid-plan read. Knowing that before the bill
   * is saved lets the sheet say so up front instead of failing afterwards.
   * Unknown (still loading, or the lookup failed) is treated as allowed: the
   * server is the real gate, and a wrong lock is worse than a late message.
   */
  const [hasPaidPlan, setHasPaidPlan] = useState<boolean | null>(null);
  const [readPrices, setReadPrices] = useState<{ pdf?: number; screenshots?: number; emiLetter?: number }>();
  useEffect(() => {
    if (!token) return;
    let active = true;
    fetchBillingStatus(token)
      .then((status) => {
        if (active) {
          setHasPaidPlan(
            status.subscription_status === 'active' || status.subscription_status === 'cancelled'
          );
          setReadPrices({
            pdf: status.credits.capture_credits?.statement_pdf,
            screenshots: status.credits.capture_credits?.statement_screenshots,
            emiLetter: status.credits.capture_credits?.emi_letter,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token]);

  // The rules are edited in their own sheet, so they are read again as it closes.
  const loadRulePhrases = useCallback(() => {
    if (!token) return;
    listPaymentRules(token)
      .then((rules) =>
        setRulePhrases(rules.filter((rule) => rule.account_id === accountId).map((rule) => rule.phrase))
      )
      .catch(() => setRulePhrases(null));
  }, [accountId, token]);

  const loadDetails = useCallback(async () => {
    if (!token || !Number.isFinite(accountId) || accountId <= 0) {
      setIsLoading(false);
      setError('Account not found.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const [accounts, transactions] = await Promise.all([
        fetchAccounts(token),
        loadTransactions(token, { account_id: accountId, page: 1, page_size: 5 }),
      ]);
      const matchedAccount = accounts.find((candidate) => candidate.id === accountId);
      if (!matchedAccount) {
        throw new Error('Account not found.');
      }
      setAccount(matchedAccount);
      setAccounts(accounts);
      setActivity(transactions.slice(0, 5));
      // A failure (or an API without transfers) costs the section, not the screen.
      loadRulePhrases();
      fetchTransfers(token, { accountId, limit: TRANSFERS_SHOWN })
        .then(setTransfers)
        .catch(() => setTransfers(null));
      // P63: a failure costs the card, not the screen.
      fetchAccountCategories(token, accountId)
        .then(setCategories)
        .catch(() => setCategories(null));

      if (normalizeAccountType(matchedAccount.type) === 'credit_card') {
        // A failure here costs the EMI section, not the screen.
        try {
          setEmiPlans(await fetchCardEMIPlans(token, accountId));
        } catch {
          setEmiPlans([]);
        }
      }

      const currentStatement = getCurrentStatement(matchedAccount);
      if (currentStatement) {
        // A failure here costs the reconciliation banner, not the screen, so
        // it is swallowed rather than thrown.
        try {
          setStatement(await fetchStatement(token, currentStatement.id));
        } catch {
          setStatement(null);
        }
      } else {
        setStatement(null);
      }
    } catch (loadError) {
      setError(getFriendlyErrorMessage(loadError, 'Unable to load account.'));
    } finally {
      setIsLoading(false);
    }
  }, [accountId, loadRulePhrases, token]);

  useFocusEffect(
    useCallback(() => {
      void loadDetails();
    }, [loadDetails])
  );

  const visual = useMemo(() => {
    return account ? getAccountVisual(account) : accountVisuals.other;
  }, [account]);

  const accountType = account ? normalizeAccountType(account.type) : 'other';
  const canTransferFromHere = Boolean(account && canTransferWith(account) && canMakeTransfer(accounts));
  const startTransfer = () => {
    if (!account) return;
    router.push({ pathname: '/transfers/manage', params: { from: String(account.id) } });
  };
  const isCreditCard = accountType === 'credit_card';
  const drawnCard = account && isDrawnCard(account) ? account : null;
  const unlinkedIssuer = drawnCard && !drawnCard.card_product_id ? drawnCard.provider_id ?? '' : '';
  useEffect(() => {
    if (!token || !unlinkedIssuer) {
      setCanPickProduct(false);
      return;
    }
    let active = true;
    fetchCardProducts(token, unlinkedIssuer)
      .then((products) => {
        if (active) setCanPickProduct(products.length > 0);
      })
      .catch(() => {
        if (active) setCanPickProduct(false);
      });
    return () => {
      active = false;
    };
  }, [token, unlinkedIssuer]);
  const openedFromAdd = useRef(false);
  useEffect(() => {
    if (add !== 'statement' || !isCreditCard || openedFromAdd.current) return;
    openedFromAdd.current = true;
    setStatementError(null);
    setIsStatementSheetVisible(true);
  }, [add, isCreditCard]);
  const dueLabel = account ? getCreditDueLabel(account.due_day) : null;
  const reminderLabel = account ? getCreditReminderLabel(account) : null;
  // The hero was labelled "Balance"/"Total Due" over a number that was neither:
  // a stale manual figure, or on a card the credit limit itself.
  const headline = account ? getAccountHeadline(account) : null;
  const creditUsage = account ? getCreditUsage(account) : null;
  const cardLimit = account ? getCardLimit(account) : null;
  const currentStatement = account ? getCurrentStatement(account) : null;
  const canMarkPaidOff = Boolean(
    isCreditCard &&
    !currentStatement &&
    cardLimit?.outstanding_source === 'ledger' &&
    cardLimit.outstanding > 0
  );
  const lastActivity = account ? getLastActivityLabel(account) : null;
  const paysFrom = account ? paysFromAccount(account, accounts) : null;
  const waysToPay = account ? linkedWays(account, accounts) : [];
  // What the linked debit card / UPI moved this month is already in the
  // balance above but not in this account's own figures; say so, or the
  // balance falls with nothing here to explain it.
  const linkedMonthLine = describeLinkedMonth(account?.summary?.linked, waysToPay.map((way) => way.name));
  const setupItems = useMemo(() => (account ? getAccountSetupItems(account) : []), [account]);
  const setupList = canPickProduct ? [...setupItems, cardProductSetupItem] : setupItems;
  const setupDone = setupList.filter((item) => item.complete).length;
  const setupComplete = setupDone === setupList.length;
  // Saving the last detail closes the list, for good: a card that later gains
  // something to set up must not open it by itself.
  useEffect(() => {
    if (account && setupComplete) setSection((open) => (open === 'setup' ? null : open));
  }, [account, setupComplete]);
  // Delete is refused while any transaction uses the account, so the sheet
  // says so up front instead of offering it and failing.
  const entriesUsingAccount = account?.summary?.entries_total ?? 0;

  const handleEdit = (focus?: 'details') => {
    if (!account) return;
    router.push({
      pathname: '/accounts/manage',
      params: { id: String(account.id), ...(focus ? { focus } : {}) },
    });
  };

  /** P62: a missing detail saved from its checklist row. */
  const saveSetupDetail = async (item: AccountSetupItem, value: string) => {
    if (!token || !account) return;
    if (item.key === 'balance') {
      await setAccountBalance(token, account.id, Number(value.replace(/[^0-9.-]/g, '')));
    } else {
      await updateAccount(token, account.id, toAccountPayload(withSetupDetail(account, item.key, value)));
    }
    haptics.saved();
    await loadDetails();
  };

  /** P61: the add form, already on this account. */
  const addTransaction = () => {
    if (!account) return;
    router.push({ pathname: '/transactions', params: { accountId: String(account.id), compose: '1' } });
  };

  const handleSetDefault = async () => {
    if (!token || !account || account.is_default) return;
    setIsPending(true);
    setError(null);
    try {
      await updateAccount(token, account.id, toAccountPayload({ ...account, is_default: true }));
      await loadDetails();
    } catch (updateError) {
      setError(getFriendlyErrorMessage(updateError, 'Unable to update account.'));
    } finally {
      setIsPending(false);
    }
  };

  const handleDelete = () => {
    if (!token || !account) return;
    setIsPending(true);
    setError(null);
    void deleteAccount(token, account.id)
      .then(() => {
        setIsDeleteDialogVisible(false);
        router.back();
      })
      .catch((deleteError: unknown) => {
        if (deleteError instanceof AccountApiError && deleteError.code === 'account_in_use') {
          setError('Move or delete linked transactions before deleting this account.');
          return;
        }
        setError(getFriendlyErrorMessage(deleteError, 'Unable to delete account.'));
      })
      .finally(() => setIsPending(false));
  };

  const handleMarkPaidOff = async (payment: StatementPaymentPayload) => {
    if (!token || !account || !canMarkPaidOff || isPending) return;
    setIsPending(true);
    setPaidOffError(null);
    try {
      await markCardPaidOff(token, account.id, payment);
      setIsPaidOffDialogVisible(false);
      await loadDetails();
    } catch (markError) {
      setPaidOffError(getFriendlyErrorMessage(markError, 'Unable to mark this card paid off.'));
    } finally {
      setIsPending(false);
    }
  };

  const openSettings = () => {
    if (!account) return;
    setIsActionsSheetVisible(true);
  };

  const handleSaveStatement = async (payload: CardStatementPayload, read?: StatementRead) => {
    if (!token || !account) return;
    setIsSubmittingStatement(true);
    setStatementError(null);
    try {
      const saved = await saveCardStatement(token, account.id, payload);
      setStatement(saved);
      setIsStatementSheetVisible(false);
      if (read) {
        // The bill had to exist first: the check compares the rows with this
        // cycle. The rows and card updates go by key, not in the URL.
        const intake = putStatementIntake(intakeFromRead(read, account));
        router.push({
          pathname: '/statements/review',
          params: { id: String(saved.id), intake },
        });
        void loadDetails();
        return;
      }
      // The bill changes the card's outstanding and available limit, both of
      // which live on the account, so the whole screen is refetched.
      await loadDetails();
      // A file read offers its card updates on the statement check instead,
      // so this only asks for a statement entered by hand.
      if (isStatementDaySuggestion(saved.statement_day_suggestion)) {
        setDaySuggestion(saved.statement_day_suggestion);
      }
    } catch (saveError) {
      setStatementError(getFriendlyErrorMessage(saveError, 'Unable to save this statement.'));
    } finally {
      setIsSubmittingStatement(false);
    }
  };

  const handleRecordPayment = async (payload: StatementPaymentPayload, idempotencyKey?: string) => {
    if (!token || !statement) return;
    setIsSubmittingStatement(true);
    setStatementError(null);
    try {
      const updated = await recordStatementPayment(token, statement.id, payload, idempotencyKey);
      setStatement(updated);
      setIsPaymentSheetVisible(false);
      await loadDetails();
    } catch (paymentError) {
      const message = await refreshAfterMoneyWriteConflict(paymentError, loadDetails);
      setStatementError(message ?? getFriendlyErrorMessage(paymentError, 'Unable to record this payment.'));
    } finally {
      setIsSubmittingStatement(false);
    }
  };

  const openCurrentStatement = () => {
    if (!currentStatement) return;
    router.push({ pathname: '/statements/[id]', params: { id: String(currentStatement.id) } });
  };

  const openAddStatement = () => {
    setSection(null);
    setStatementError(null);
    setIsStatementSheetVisible(true);
  };

  const openAddEMI = () => {
    setSection(null);
    setIsActionsSheetVisible(false);
    setStatementError(null);
    setIsEmiSheetVisible(true);
  };

  const closeSection = () => {
    if (section === 'rules') loadRulePhrases();
    setSection(null);
  };

  /** Leaves the sheet for another screen, so Back returns to the page. */
  const leaveSection = (go: () => void) => {
    setSection(null);
    go();
  };

  /**
   * `payer` is the friend paying the EMI back (Friend's EMI). They are added
   * to the plan once it exists, so a plan that was created is never lost to a
   * friend who could not be added: the plan stays, and its own screen is where
   * adding them is tried again.
   */
  const handleCreateEMIPlan = async (
    payload: EMIPlanPayload,
    payer?: EMIPlanPayerInput,
    payerName?: string,
    letter?: EMIPlanLetterChoice
  ) => {
    if (!token || !account) return;
    setIsSubmittingStatement(true);
    setStatementError(null);
    let created: EMIPlan;
    try {
      // The letter first: an EMI is never saved without the record it came from.
      const files = letter ? await uploadEMILetter(token, letter.source) : null;
      created = await createCardEMIPlan(token, letter?.accountId ?? account.id, {
        ...payload,
        ...(files ? { letter_files: files } : null),
      });
    } catch (createError) {
      setStatementError(getFriendlyErrorMessage(createError, 'Unable to create this EMI plan.'));
      setIsSubmittingStatement(false);
      return;
    }
    setIsEmiSheetVisible(false);
    let payerError: string | null = null;
    if (payer) {
      try {
        // A purchase dated in the past can start with months already billed.
        const billed = billedInstallmentCount(created.installments);
        const includeBilled =
          billed > 0 &&
          (await dialog.confirm({
            title: 'Months already billed',
            message: `${includeBilledQuestion(billed, payerName ? firstName(payerName) : 'your friend')} If not, they start from the next one.`,
            confirmLabel: 'Add them',
            cancelLabel: 'Start from next',
          }));
        await saveEMIPlanPayer(token, created.id, {
          ...payer,
          ...(includeBilled ? { include_billed: true } : {}),
        });
      } catch (saveError) {
        payerError = getFriendlyErrorMessage(saveError, 'Unable to add your friend to this EMI.');
      }
    }
    setIsSubmittingStatement(false);
    // A new plan blocks limit immediately, so the card's headline changes.
    void loadDetails();
    if (payerError) {
      await dialog.alert({
        title: 'Plan created, friend not added',
        message: `${payerError} Open the plan to add them again.`,
        tone: 'error',
      });
    }
    // The plan's screen is where the friend's request, invite link and months
    // live, so a plan made for a friend opens there.
    // One made from a letter opens there too, to show what was made of it.
    if (payer || letter) router.push({ pathname: '/emi-plans/[id]', params: { id: String(created.id) } });
  };

  /** The letter was for an EMI already here: it goes on that one. */
  const handleAddLetterToPlan = async (
    planId: number,
    source: StatementUploadSource,
    read: EMILetterRead
  ) => {
    if (!token) return;
    setIsSubmittingStatement(true);
    setStatementError(null);
    try {
      const files = await uploadEMILetter(token, source);
      await addEMIPlanLetter(token, planId, files, letterIsComplete(read) ? read : undefined);
      setIsEmiSheetVisible(false);
      void loadDetails();
      router.push({ pathname: '/emi-plans/[id]', params: { id: String(planId) } });
    } catch (letterError) {
      setStatementError(getFriendlyErrorMessage(letterError, 'Unable to save that letter right now.'));
    } finally {
      setIsSubmittingStatement(false);
    }
  };

  const openStatementHistory = () => {
    if (!account) return;
    router.push({ pathname: '/statements', params: { accountId: String(account.id) } });
  };

  const openAllTransactions = () => {
    if (!account) return;
    router.push({ pathname: '/transactions', params: { accountId: String(account.id) } });
  };

  const openActivityItem = (transaction: Transaction) =>
    router.push({
      pathname: '/entry/[id]',
      params: {
        id: transaction.id,
        name: transaction.name,
        category: transaction.category,
        amount: String(Math.abs(transaction.amount)),
        entryType: transaction.entryType ?? 'expense',
        section: transaction.section,
        mode: transaction.mode ?? '',
        notes: transaction.notes ?? '',
        merchant: transaction.merchant ?? '',
        dateLabel: transaction.dateLabel ?? '',
        rawDate: transaction.rawDate ?? '',
        tag: transaction.tag ?? '',
      },
    });

  // Back and the title are known before the account is, so they are drawn for
  // real. Only the parts that depend on which account this turns out to be are
  // placeholders — a header that shimmers is a header claiming to be loading.
  if (isLoading && !account) {
    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: theme.background }}
        edges={['top', 'left', 'right', 'bottom']}>
        <ScreenHeader title="Account" onBack={() => router.back()} />
        <AccountDetailSkeleton />
      </SafeAreaView>
    );
  }

  if (error && !account) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <View className="flex-1 justify-center">
          <StateView
            icon="wifi-off"
            title="Account did not load"
            message={error}
            actionLabel="Try again"
            onAction={() => void loadDetails()}
          />
        </View>
      </SafeAreaView>
    );
  }

  if (!account) return null;

  // Nothing spent reads as a quiet ₹0 (board R5-AcctBank); the line under the
  // name already says there are no transactions yet.
  const isZeroHeadline = Boolean(headline?.placeholder) || (headline?.amount ?? 0) === 0;
  const usedNoun = isCreditCard ? 'card' : 'account';
  const monthFigures =
    account.summary && (account.summary.entries_total > 0 || linkedMonthLine || account.summary.received_this_month > 0)
      ? accountMonthFigures(account)
      : [];
  const activeEMIs = emiPlans.filter((plan) => plan.status === 'active');
  const blockedPrincipal = cardLimit?.emi_blocked_principal ?? 0;
  const annualFee = isCreditCard ? account.summary?.annual_fee : null;
  const topCategory = categories?.categories.reduce<AccountCategories['categories'][number] | null>(
    (top, item) => (!top || item.amount > top.amount ? item : top),
    null
  );
  const owedBefore = isCreditCard && account.summary ? (account.balance ?? 0) : 0;

  const detailRows: ComponentProps<typeof AccountDetailRow>[] = [];
  if (isCreditCard && currentStatement) {
    detailRows.push({
      testID: 'account-row-statements',
      icon: 'file-document-outline',
      title: 'Statements',
      value: 'See all or add one',
      onPress: () => setSection('statements'),
    });
  }
  // Without a due date there is nothing to remind about, and setting up
  // already asks for one.
  if (isCreditCard && reminderLabel && account.due_day) {
    detailRows.push({
      testID: 'account-row-reminder',
      icon: account.reminder_enabled === false ? 'bell-off-outline' : 'bell-ring-outline',
      title: 'Reminder',
      value: reminderRowValue(reminderLabel),
      onPress: () => handleEdit('details'),
    });
  }
  if (annualFee) {
    detailRows.push({
      testID: 'account-row-fee',
      icon: 'calendar-refresh-outline',
      title: 'Annual fee',
      value: annualFeeRowValue(annualFee),
      onPress: () => setSection('fee'),
    });
  }
  if (activeEMIs.length > 0) {
    detailRows.push({
      testID: 'account-row-emis',
      icon: 'calendar-month-outline',
      title: 'EMIs',
      value: [
        `${activeEMIs.length} active`,
        blockedPrincipal > 0 ? `${formatMoney(blockedPrincipal)} held` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      onPress: () => setSection('emis'),
    });
  }
  detailRows.push({
    testID: 'account-row-rules',
    icon: 'credit-card-check-outline',
    title: 'Used first for',
    ...(rulePhrases ? { value: usedFirstForValue(rulePhrases) } : {}),
    onPress: () => setSection('rules'),
  });
  if (topCategory) {
    detailRows.push({
      testID: 'account-row-categories',
      icon: 'chart-donut',
      title: 'Where it went',
      value: `${topCategory.category} ${formatMoney(topCategory.amount)}`,
      onPress: () => setSection('categories'),
    });
  }
  // Money moved to or from your other accounts (audit A3). Kept apart from the
  // activity below so it never reads as spending.
  if (transfers && transfers.length > 0) {
    detailRows.push({
      testID: 'account-row-transfers',
      icon: 'swap-horizontal',
      title: 'Transfers',
      value: transfers.length >= TRANSFERS_SHOWN ? `${TRANSFERS_SHOWN}+` : String(transfers.length),
      onPress: () => setSection('transfers'),
    });
  } else if (transfers && canTransferFromHere) {
    detailRows.push({
      testID: 'account-transfer',
      icon: 'swap-horizontal',
      title: 'Move money',
      value: 'To another account',
      onPress: startTransfer,
    });
  }
  if (owedBefore !== 0) {
    detailRows.push({
      testID: 'account-row-owed-before',
      icon: 'history',
      title: 'Owed before tracking',
      value: formatMoney(owedBefore),
    });
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader
        title={getAccountTypeLabel(account)}
        onBack={() => router.back()}
        rightIcon="dots-horizontal"
        rightAccessibilityLabel="Account actions"
        onRightPress={openSettings}
      />

      <RevealScrollView
        // A setup row's Save must save on the first tap, keyboard up (P62).
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {error && <ErrorBanner message={error} style={{ marginBottom: 12 }} />}

        {/* Board R5-AcctCard / R5-AcctBank: no card around the hero, the
            figure the account is opened for under its name. */}
        <View accessibilityLabel={account.name} style={styles.hero}>
          {drawnCard ? (
            // The card itself, drawn as its sketch (P91). Portrait cards stand
            // upright at the same scale.
            <View style={themeTokens.mode === 'dark' ? styles.cardShadowDark : styles.cardShadowLight}>
              <SketchCard
                testID="account-sketch-card"
                art={cardArtFor(drawnCard)}
                bank={cardBankName(drawnCard.provider_id, drawnCard.provider, drawnCard.name)}
                product={drawnCard.card_product?.name}
                last4={drawnCard.last4 || undefined}
                network={cardNetworkLabel(drawnCard.card_network)}
                holder={userDisplayName(user?.username, '')}
                width={
                  cardArtFor(drawnCard).portrait
                    ? (Math.min(342, screenWidth - 32) * CARD_H) / CARD_W
                    : Math.min(342, screenWidth - 32)
                }
              />
            </View>
          ) : (
            // Every other account drawn as its own object in its look (audit
            // L2). The figure is under it, so the drawing carries none.
            <View style={themeTokens.mode === 'dark' ? styles.cardShadowDark : styles.cardShadowLight}>
              <AccountSketch
                testID="account-sketch"
                art={artForAccount(account)}
                {...accountSketchLines(account, accounts, { withFigure: false })}
                width={Math.min(342, screenWidth - 32)}
              />
            </View>
          )}
          <ThemedText numberOfLines={1} style={[styles.heroName, { color: theme.text }]}>
            {account.name}
          </ThemedText>
          <ThemedText tone="muted" numberOfLines={1} style={styles.body}>
            {`${formatAccountIdentifier(account)} · ${describeLastUse(lastActivity)}`}
          </ThemedText>

          {/* A card with a limit leads with what it has left to spend — the
              number people open a card screen to find. */}
          {cardLimit ? (
            <CardLimitRing limit={cardLimit} />
          ) : (
            <>
              <ThemedText
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.heroAmount, { color: isZeroHeadline ? theme.muted : theme.text }]}>
                {formatMoney(headline?.amount ?? 0)}
              </ThemedText>
              <ThemedText tone="muted" style={styles.body}>
                {headline?.label}
              </ThemedText>
            </>
          )}

          {/* A linked card says where its money comes from, and opens it. A
              bank account names what its balance also counts. */}
          {paysFrom ? (
            <PressableView
              testID="account-pays-from"
              accessibilityRole="button"
              accessibilityLabel={`Pays from ${accountShortName(paysFrom)}. Open it`}
              onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: String(paysFrom.id) } })}
              style={[
                styles.pickProduct,
                styles.paysFrom,
                { borderColor: theme.border, backgroundColor: theme.card },
              ]}
              pressedStyle={styles.pressedRow}>
              <MaterialCommunityIcons name="link-variant" size={16} color={theme.text} />
              <ThemedText
                numberOfLines={1}
                style={[styles.pickProductLabel, styles.paysFromLabel, { color: theme.text }]}>
                {`Pays from ${accountShortName(paysFrom)}`}
              </ThemedText>
              <MaterialCommunityIcons name="chevron-right" size={16} color={theme.text} />
            </PressableView>
          ) : waysToPay.length > 0 ? (
            <ThemedText testID="account-linked-ways" tone="muted" style={[styles.body, styles.linkedWays]}>
              {`Counts what you pay with ${waysToPay.map((way) => way.name).join(' and ')}`}
            </ThemedText>
          ) : null}

          {/* The ring already carries utilisation, so the bar would be the
              same fact twice. */}
          {creditUsage && !cardLimit && (
            <View style={styles.usage}>
              <CreditUsageBar usage={creditUsage} trackColor={theme.track} />
            </View>
          )}

          {/* Superseded by the statement card once a real bill exists, which
              knows the actual due date rather than inferring it. */}
          {isCreditCard && dueLabel && !currentStatement && (
            <View style={[styles.duePill, { backgroundColor: theme.warningSurface }]}>
              <MaterialCommunityIcons name="clock-outline" size={14} color={theme.warning} />
              <ThemedText tone="warning" style={styles.duePillLabel}>
                {dueLabel}
              </ThemedText>
            </View>
          )}
        </View>

        {!setupComplete ? (
          <View style={[styles.card, styles.setup, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <AccountDetailRow
              testID="account-setup"
              icon="format-list-checks"
              title="Finish setting up"
              value={`${setupDone} of ${setupList.length}`}
              onPress={() => setSection('setup')}
            />
          </View>
        ) : null}

        {isCreditCard &&
          (currentStatement ? (
            <StatementSummaryCard
              statement={currentStatement}
              gap={reconciliationLine(statement?.reconciliation)}
              onRecordPayment={() => {
                setStatementError(null);
                setIsPaymentSheetVisible(true);
              }}
              onPress={openCurrentStatement}
            />
          ) : (
            <BillCard
              tint={visual.bg}
              hue={visual.color}
              onAdd={openAddStatement}
              onMarkPaidOff={
                canMarkPaidOff
                  ? () => {
                      setPaidOffError(null);
                      setIsPaidOffDialogVisible(true);
                    }
                  : undefined
              }
            />
          ))}

        {monthFigures.length > 0 ? (
          <>
            <SectionTitle title="This month" />
            <View
              testID="account-month"
              style={[styles.card, styles.strip, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {monthFigures.map((figure, index) => (
                <View
                  key={figure.label}
                  style={[
                    styles.figure,
                    monthFigures.length > 3 && styles.figureTight,
                    index > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border },
                  ]}>
                  <ThemedText tone="muted" numberOfLines={1} adjustsFontSizeToFit style={styles.figureLabel}>
                    {figure.label}
                  </ThemedText>
                  <ThemedText numberOfLines={1} adjustsFontSizeToFit style={[styles.figureValue, { color: theme.text }]}>
                    {figure.value}
                  </ThemedText>
                </View>
              ))}
            </View>
            {linkedMonthLine ? (
              <ThemedText testID="account-linked-month" tone="muted" style={[styles.body, styles.linkedMonth]}>
                {linkedMonthLine}
              </ThemedText>
            ) : null}
          </>
        ) : null}

        {/* One line each; what was a block here is behind its line. */}
        <SectionTitle title="Details" />
        <View
          testID="account-details"
          style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {detailRows.map((row, index) => (
            <AccountDetailRow key={row.title} {...row} divider={index > 0} />
          ))}
        </View>

        <SectionTitle
          title="Recent activity"
          action={
            activity.length > 0 ? (
              <View style={styles.activityActions}>
                {/* P61: log one here, already on this account. */}
                <PressableView
                  testID="account-add-transaction"
                  accessibilityRole="button"
                  accessibilityLabel="Add a transaction"
                  onPress={addTransaction}
                  style={styles.seeAll}
                  pressedStyle={styles.pressed}>
                  <MaterialCommunityIcons name="plus" size={16} color={theme.text} />
                  <ThemedText style={[styles.textLinkLabel, { color: theme.text }]}>Add</ThemedText>
                </PressableView>
                <PressableView accessibilityRole="button" onPress={openAllTransactions} style={styles.seeAll} pressedStyle={styles.pressed}>
                  <ThemedText style={[styles.textLinkLabel, { color: theme.text }]}>See all</ThemedText>
                  <MaterialCommunityIcons name="chevron-right" size={16} color={theme.text} />
                </PressableView>
              </View>
            ) : null
          }
        />
        {activity.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {activity.map((transaction, index) => {
              const isIncome = transaction.entryType === 'income' || transaction.amount >= 0;
              return (
                <TransactionItem
                  key={transaction.id}
                  variant="list"
                  icon={transaction.icon as string}
                  title={transaction.name}
                  category={transaction.category}
                  amount={Math.abs(transaction.amount)}
                  date={formatRelativeDay(transaction.rawDate) ?? transaction.section ?? ''}
                  color={transaction.color}
                  bgColor={transaction.bgColor}
                  isIncome={isIncome}
                  showDivider={index < activity.length - 1}
                  onPress={() => openActivityItem(transaction)}
                />
              );
            })}
          </View>
        ) : (
          <View style={[styles.card, styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <ThemedText style={[styles.rowTitle, { color: theme.text }]}>No transactions yet</ThemedText>
            <ThemedText tone="muted" style={styles.body}>
              Anything you pay from this account shows here.
            </ThemedText>
            <Button
              testID="account-add-first-transaction"
              label="Add a transaction"
              icon="plus"
              variant="outline"
              height={40}
              onPress={addTransaction}
              style={styles.emptyAction}
            />
          </View>
        )}
      </RevealScrollView>

      {/* Board R5-AcctActions. */}
      <AnimatedBottomSheet
        visible={isActionsSheetVisible}
        onClose={() => setIsActionsSheetVisible(false)}
        sheetStyle={[styles.sheet, { backgroundColor: theme.card, paddingBottom: sheetBottom }]}>
        <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />
        <View style={styles.sheetHead}>
          <View style={styles.flexText}>
            <ThemedText numberOfLines={1} style={[styles.sheetTitle, { color: theme.text }]}>
              {account.name}
            </ThemedText>
            <ThemedText tone="muted" numberOfLines={1} style={styles.caption}>
              {formatAccountIdentifier(account)}
            </ThemedText>
          </View>
          <SheetCloseButton accessibilityLabel="Close account actions" onPress={() => setIsActionsSheetVisible(false)} />
        </View>
        {!account.is_default && (
          <SettingsRow
            icon="star-outline"
            title="Set as default"
            subtitle="Use it first when a payment matches"
            onPress={() => {
              setIsActionsSheetVisible(false);
              void handleSetDefault();
            }}
          />
        )}
        <SettingsRow
          icon="pencil-outline"
          title="Edit account"
          subtitle="Name, type, limit, due date and reminders"
          divider={!account.is_default}
          onPress={() => {
            setIsActionsSheetVisible(false);
            handleEdit();
          }}
        />
        {isCreditCard ? (
          <SettingsRow
            testID="account-add-emi"
            icon="calendar-month-outline"
            title="Add an EMI"
            subtitle="Upload the bank’s letter, or fill it in"
            divider
            onPress={openAddEMI}
          />
        ) : null}
        <SettingsRow
          tone="danger"
          icon="delete-outline"
          title="Delete account"
          divider
          disabled={entriesUsingAccount > 0}
          subtitle={
            entriesUsingAccount > 0
              ? `${entriesUsingAccount} transaction${entriesUsingAccount === 1 ? ' uses' : 's use'} this ${usedNoun}. Move ${entriesUsingAccount === 1 ? 'it' : 'them'} to another account first.`
              : 'Removes it from Finnri for good'
          }
          onPress={() => {
            setIsActionsSheetVisible(false);
            setIsDeleteDialogVisible(true);
          }}
        />
      </AnimatedBottomSheet>

      <AccountSectionSheet
        visible={section === 'setup'}
        title={account.name}
        onClose={closeSection}>
        <SetupChecklist
          title="Finish setting up"
          items={setupList}
          onAdd={(item) => leaveSection(() => handleEdit(item.key === 'product' ? undefined : 'details'))}
          inlineFieldFor={(item) => setupInlineField(account, item)}
          onSaveInline={saveSetupDetail}
        />
      </AccountSectionSheet>

      <AccountSectionSheet visible={section === 'statements'} title="Statements" onClose={closeSection}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <AccountDetailRow
            icon="file-document-multiple-outline"
            title="All statements"
            onPress={() => leaveSection(openStatementHistory)}
          />
          <AccountDetailRow icon="plus" title="Add a statement" divider onPress={openAddStatement} />
        </View>
      </AccountSectionSheet>

      <AccountSectionSheet visible={section === 'fee'} title="Annual fee" onClose={closeSection}>
        {annualFee ? (
          <AnnualFeeCard status={annualFee} onEdit={() => leaveSection(() => handleEdit('details'))} />
        ) : null}
      </AccountSectionSheet>

      <AccountSectionSheet visible={section === 'emis'} title="EMIs" onClose={closeSection}>
        <EMIPlansSection
          plans={emiPlans}
          blockedPrincipal={blockedPrincipal}
          onAdd={openAddEMI}
          onOpenPlan={(plan) =>
            leaveSection(() => router.push({ pathname: '/emi-plans/[id]', params: { id: String(plan.id) } }))
          }
        />
      </AccountSectionSheet>

      <AccountSectionSheet
        visible={section === 'rules'}
        title={`Use this ${usedNoun} for`}
        onClose={closeSection}>
        <PaymentRulesSection token={token} account={account} accounts={accounts} usedNoun={usedNoun} />
      </AccountSectionSheet>

      <AccountSectionSheet
        visible={section === 'categories'}
        title="Where it went this month"
        onClose={closeSection}>
        {categories ? (
          <AccountCategoriesCard
            data={categories}
            onOpenCategory={(category) => {
              const month = entryMonthRange(null);
              leaveSection(() =>
                openFilteredTransactions({
                  accountId: account.id,
                  category,
                  type: 'Expense',
                  startDate: month.start,
                  endDate: month.end,
                })
              );
            }}
          />
        ) : null}
      </AccountSectionSheet>

      <AccountSectionSheet visible={section === 'transfers'} title="Transfers" onClose={closeSection}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {(transfers ?? []).map((transfer, index) => {
            const row = transferRowFor(transfer, account.id, accounts);
            return (
              <ListRow
                key={transfer.id}
                testID={`account-transfer-${transfer.id}`}
                icon="swap-horizontal"
                hue={theme.muted}
                title={row.title}
                meta={row.meta}
                amount={row.amountLabel}
                status={formatRelativeDay(transfer.date) ?? transfer.date}
                divider={index > 0}
                accessibilityLabel={`${row.title}, ${row.amountLabel}, transfer, not spending`}
                onPress={() =>
                  leaveSection(() =>
                    router.push({ pathname: '/transfers/manage', params: { id: String(transfer.id) } })
                  )
                }
              />
            );
          })}
        </View>
        {canTransferFromHere ? (
          <Button
            testID="account-transfer"
            label="Move money"
            icon="swap-horizontal"
            variant="outline"
            height={44}
            onPress={() => leaveSection(startTransfer)}
            style={styles.moveMoney}
          />
        ) : null}
      </AccountSectionSheet>

        <ThemedDeleteDialog
          visible={isDeleteDialogVisible}
          title={`Delete ${account.name}?`}
          message="No transactions use it. This cannot be undone."
          confirmLabel="Delete"
          loading={isPending}
          onCancel={() => setIsDeleteDialogVisible(false)}
          onConfirm={handleDelete}
        />

        {/* Not a yes/no any more: it asks, optionally, where the money came
            from, so that account's balance drops too — as a card payment,
            never as spending, since the card's spends are already logged. */}
        {canMarkPaidOff && account ? (
          <PaymentFormSheet
            variant="paid-off"
            visible={isPaidOffDialogVisible}
            remainingDue={cardLimit?.outstanding ?? 0}
            minimumDue={0}
            accounts={accounts}
            cardId={account.id}
            submitting={isPending}
            error={paidOffError}
            onClose={() => {
              if (!isPending) setIsPaidOffDialogVisible(false);
            }}
            onSubmit={(payment) => void handleMarkPaidOff(payment)}
          />
        ) : null}

        {isCreditCard && (
          <>
            <StatementFormSheet
              visible={isStatementSheetVisible}
              card={account}
              submitting={isSubmittingStatement}
              error={statementError}
              onClose={() => setIsStatementSheetVisible(false)}
              onSubmit={handleSaveStatement}
              onReadSource={(source, password) => {
                if (!token) return Promise.reject(new Error('Please sign in again.'));
                return readStatementFile(token, account.id, source, password);
              }}
              screenshotsLocked={hasPaidPlan === false}
              prices={readPrices}
              onSeePlans={() => {
                setIsStatementSheetVisible(false);
                router.push('/billing');
              }}
            />
            <StatementDayDriftDialog
              token={token}
              card={account}
              suggestion={daySuggestion}
              onClose={(moved) => {
                setDaySuggestion(null);
                if (moved) void loadDetails();
              }}
              onError={setError}
            />
            <EMIPlanFormSheet
              visible={isEmiSheetVisible}
              cardName={account.name}
              card={account}
              accounts={accounts}
              letterCredits={readPrices?.emiLetter}
              onAddToPlan={(planId, source, read) => void handleAddLetterToPlan(planId, source, read)}
              submitting={isSubmittingStatement}
              error={statementError}
              onClose={() => setIsEmiSheetVisible(false)}
              onSubmit={handleCreateEMIPlan}
            />
            <PaymentFormSheet
              visible={isPaymentSheetVisible}
              remainingDue={currentStatement?.remaining_due ?? 0}
              minimumDue={currentStatement?.minimum_due ?? 0}
              accounts={accounts}
              cardId={account.id}
              submitting={isSubmittingStatement}
              error={statementError}
              onClose={() => setIsPaymentSheetVisible(false)}
              onSubmit={handleRecordPayment}
            />
          </>
        )}
    </SafeAreaView>
  );
}

/**
 * The month in one strip: what went out, how many entries, what came in when
 * anything did, and all time. A wallet's or bank account's balance is the hero
 * figure (getAccountHeadline), so it is not repeated here.
 */
function accountMonthFigures(account: Account) {
  const summary = account.summary;
  if (!summary) return [];
  const isCreditCard = normalizeAccountType(account.type) === 'credit_card';
  return [
    { label: 'Spent', value: formatMoney(summary.spent_this_month) },
    { label: 'Transactions', value: String(summary.entries_this_month) },
    ...(summary.received_this_month > 0
      ? [{ label: isCreditCard ? 'Paid off' : 'Money in', value: formatMoney(summary.received_this_month) }]
      : []),
    { label: 'All time', value: formatMoney(summary.lifetime_spent) },
  ];
}

const styles = StyleSheet.create({
  activityActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  emptyAction: {
    alignSelf: 'flex-start',
    marginTop: 12,
  },
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  hero: {
    alignItems: 'center',
    marginTop: 4,
  },
  cardShadowLight: {
    borderRadius: 14,
    shadowColor: '#281E3C',
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  cardShadowDark: {
    borderRadius: 14,
    shadowColor: '#000000',
    shadowOpacity: 0.6,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  linkedWays: {
    marginTop: 6,
    textAlign: 'center',
  },
  linkedMonth: {
    marginTop: 8,
    paddingHorizontal: 4,
  },
  // A long bank name shortens inside the pill instead of pushing past the hero.
  paysFrom: {
    maxWidth: '100%',
  },
  paysFromLabel: {
    flexShrink: 1,
  },
  pickProduct: {
    marginTop: 12,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  pickProductLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  pressedRow: {
    opacity: 0.7,
  },
  heroTile: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    marginTop: 12,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
  },
  heroAmount: {
    marginTop: 14,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  usage: {
    alignSelf: 'stretch',
    paddingHorizontal: 8,
  },
  duePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  duePillLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  setup: {
    marginTop: 20,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  section: {
    marginTop: 12,
  },
  billBody: {
    padding: 14,
  },
  billHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  billButton: {
    marginTop: 12,
  },
  tile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  strong: {
    fontWeight: '600',
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  linkRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 14,
    paddingRight: 12,
    borderTopWidth: 1,
  },
  linkLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  textLinkLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  seeAll: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionHead: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  strip: {
    flexDirection: 'row',
    paddingVertical: 14,
    paddingHorizontal: 2,
  },
  figure: {
    flex: 1,
    gap: 2,
    paddingHorizontal: 12,
  },
  /** Four figures: each as wide as it needs, so a long total takes room from a short count. */
  figureTight: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    paddingHorizontal: 8,
  },
  moveMoney: {
    marginTop: 12,
  },
  figureLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  figureValue: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    padding: 16,
    gap: 2,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 8,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 8,
    paddingTop: 4,
    paddingBottom: 8,
  },
  sheetTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});

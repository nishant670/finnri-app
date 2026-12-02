import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { NeutralTile } from '@/components/profile/SettingsRow';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { KeyboardAvoidingScreen } from '@/components/ui/KeyboardAvoidingScreen';
import { PressableView } from '@/components/ui/PressableView';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { ApiError, getFriendlyErrorMessage } from '@/lib/api-error';
import {
  CREDIT_REQUEST_AMOUNTS,
  cancelCreditRequest,
  createCreditRequest,
  creditRequestProblem,
  creditRequestSummary,
  creditRequestWaitLine,
  fetchCreditRequests,
  parseCreditAmount,
  pendingCreditRequest,
  type CreditRequest,
  type CreditRequestsState,
} from '@/lib/credit-requests';

const FALLBACK_LIMITS = { min_credits: 10, max_credits: 500, min_reason: 20, max_reason: 500 };

const STATUS_ICONS: Record<CreditRequest['status'], 'timer-sand' | 'gift-outline' | 'close-circle-outline' | 'undo'> = {
  pending: 'timer-sand',
  approved: 'gift-outline',
  declined: 'close-circle-outline',
  cancelled: 'undo',
};

/**
 * Ask the Finnri team for free AI credits. Reached by a quiet link under the
 * passes on Plans & credits: buying a pass comes first, this is a favour.
 * Guests are pointed at sign-up; the trial is all a guest gets.
 */
export default function CreditRequestScreen() {
  const router = useRouter();
  const { token } = useAuthStore();
  const { colors } = useThemeTokens();
  const dialog = useAppDialog();
  const footerBottom = useBottomInset(20);

  const [state, setState] = useState<CreditRequestsState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('100');
  const [amountTouched, setAmountTouched] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      setState(await fetchCreditRequests(token));
    } catch (error) {
      setLoadError(getFriendlyErrorMessage(error, 'Unable to load your credit requests right now.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const limits = state ?? FALLBACK_LIMITS;
  const amount = parseCreditAmount(amountText);
  const problem = creditRequestProblem(amount, reason, limits);
  const pending = pendingCreditRequest(state);
  const waitLine = creditRequestWaitLine(state);
  const formOpen = Boolean(state?.can_request);
  const history = (state?.requests ?? []).filter((request) => request.id !== pending?.id);

  const submit = async () => {
    if (!token || amount == null || problem) return;
    setSubmitting(true);
    try {
      await createCreditRequest(token, { credits: amount, reason });
      setReason('');
      await load();
      void dialog.alert({
        title: 'Request sent',
        message: `You asked for ${amount.toLocaleString('en-IN')} credits. You'll get a notification when the team decides.`,
        tone: 'success',
        buttonLabel: 'Done',
      });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === 'credit_request_pending' || code === 'credit_request_too_soon' || code === 'login_required_for_credit_request') {
        await load();
      }
      void dialog.alert({
        title: "Couldn't send",
        message:
          code === 'credit_request_pending'
            ? 'You already have a request waiting for review.'
            : code === 'credit_request_too_soon'
              ? 'You can ask again a week after your last request was decided.'
              : code === 'login_required_for_credit_request'
                ? 'Create a free account first, then ask the Finnri team for credits.'
                : getFriendlyErrorMessage(error, 'Check your connection and try again. Your message is still here.'),
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const withdraw = async () => {
    if (!token || !pending) return;
    const confirmed = await dialog.confirm({
      title: 'Withdraw this request?',
      message: `Your request for ${pending.credits.toLocaleString('en-IN')} credits will be taken back. You can send a new one any time.`,
      confirmLabel: 'Withdraw',
      cancelLabel: 'Keep it',
      tone: 'warning',
    });
    if (!confirmed) return;
    setWithdrawing(true);
    try {
      await cancelCreditRequest(token, pending.id);
      await load();
    } catch (error) {
      await load();
      void dialog.alert({
        title: "Couldn't withdraw",
        message: getFriendlyErrorMessage(error, 'Try again in a moment.'),
        tone: 'error',
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const cardStyle = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Ask for free credits" onBack={() => router.back()} />

      <KeyboardAvoidingScreen showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {loading && !state ? (
          <SkeletonFrame label="Loading your requests" testID="credit-request-skeleton">
            <SkeletonRows count={3} lines={2} />
          </SkeletonFrame>
        ) : loadError && !state ? (
          <View style={[cardStyle, styles.message]}>
            <ThemedText style={[styles.caption, { color: colors.text }]}>{loadError}</ThemedText>
            <Button variant="outline" height={40} label="Try again" onPress={() => void load()} style={styles.retry} />
          </View>
        ) : (
          <>
            {state?.requires_account ? (
              <View testID="credit-request-needs-account" style={[cardStyle, styles.message]}>
                <NeutralTile icon="account-arrow-up-outline" />
                <ThemedText style={[styles.rowTitle, styles.centered, { color: colors.text }]}>
                  Free credits need an account
                </ThemedText>
                <ThemedText tone="muted" style={[styles.caption, styles.centered]}>
                  As a guest you get the free trial credits. Create a free account to keep what you log, and then you
                  can ask the Finnri team for more.
                </ThemedText>
                <PrimaryButton
                  testID="credit-request-create-account"
                  label="Create account"
                  onPress={() => router.push('/auth?mode=link')}
                  style={styles.fullWidth}
                />
              </View>
            ) : pending ? (
              <View testID="credit-request-pending" style={[cardStyle, styles.pendingCard]}>
                <View style={styles.rowHead}>
                  <NeutralTile icon="timer-sand" />
                  <View style={styles.flexText}>
                    <ThemedText style={[styles.rowTitle, { color: colors.text }]}>
                      {creditRequestSummary(pending).title}
                    </ThemedText>
                    <ThemedText tone="muted" style={styles.small}>
                      {creditRequestSummary(pending).detail}
                    </ThemedText>
                  </View>
                </View>
                <ThemedText tone="muted" numberOfLines={4} style={[styles.caption, styles.quote]}>
                  “{pending.reason}”
                </ThemedText>
                {waitLine ? (
                  <ThemedText tone="muted" style={styles.caption}>
                    {waitLine}
                  </ThemedText>
                ) : null}
                <Button
                  variant="outline"
                  height={40}
                  label="Withdraw request"
                  loading={withdrawing}
                  onPress={() => void withdraw()}
                  style={styles.retry}
                />
              </View>
            ) : formOpen ? (
              <>
                <ThemedText tone="muted" style={styles.intro}>
                  Out of AI credits? Tell us how many you need and why. The Finnri team reads every request and
                  will let you know.
                </ThemedText>

                <ThemedText style={[styles.label, { color: colors.text }]}>How many credits?</ThemedText>
                <View accessibilityRole="radiogroup" style={styles.chips}>
                  {CREDIT_REQUEST_AMOUNTS.filter((n) => n >= limits.min_credits && n <= limits.max_credits).map((n) => {
                    const active = amount === n;
                    return (
                      <PressableView
                        key={n}
                        testID={`credit-amount-${n}`}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => {
                          setAmountText(String(n));
                          setAmountTouched(true);
                        }}
                        style={[
                          styles.chip,
                          active
                            ? { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill }
                            : { backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                        pressedStyle={styles.pressed}>
                        <ThemedText style={[styles.chipLabel, { color: colors.text, fontWeight: active ? '700' : '500' }]}>
                          {n}
                        </ThemedText>
                      </PressableView>
                    );
                  })}
                </View>
                <TextInput
                  testID="credit-request-amount"
                  accessibilityLabel="Credits to ask for"
                  value={amountText}
                  onChangeText={(text) => {
                    setAmountText(text.replace(/[^0-9]/g, '').slice(0, 4));
                    setAmountTouched(true);
                  }}
                  keyboardType="number-pad"
                  placeholder={`${limits.min_credits}–${limits.max_credits}`}
                  placeholderTextColor={colors.muted}
                  style={[styles.amountInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                />
                <ThemedText tone="muted" style={styles.small}>
                  Between {limits.min_credits} and {limits.max_credits} credits.
                </ThemedText>

                <ThemedText style={[styles.label, { color: colors.text }]}>Why do you need them?</ThemedText>
                <View style={[cardStyle, styles.reasonCard]}>
                  <TextInput
                    testID="credit-request-reason"
                    accessibilityLabel="Why you need free credits"
                    value={reason}
                    onChangeText={setReason}
                    placeholder="For example: I'm scanning a month of bills from a family trip."
                    placeholderTextColor={colors.muted}
                    multiline
                    maxLength={limits.max_reason}
                    textAlignVertical="top"
                    style={[styles.reason, { color: colors.text }]}
                  />
                  <ThemedText tone="muted" style={styles.counter}>
                    {reason.length} / {limits.max_reason}
                  </ThemedText>
                </View>
              </>
            ) : waitLine ? (
              <View style={[cardStyle, styles.message]}>
                <NeutralTile icon="calendar-clock" />
                <ThemedText style={[styles.caption, styles.centered, { color: colors.text }]}>{waitLine}</ThemedText>
              </View>
            ) : null}

            {history.length > 0 ? (
              <>
                <ThemedText style={[styles.label, { color: colors.text }]}>Earlier requests</ThemedText>
                <View style={cardStyle}>
                  {history.map((request, index) => {
                    const summary = creditRequestSummary(request);
                    return (
                      <View
                        key={request.id}
                        testID={`credit-request-${request.id}`}
                        style={[
                          styles.historyRow,
                          index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                        ]}>
                        <NeutralTile icon={STATUS_ICONS[request.status]} />
                        <View style={styles.flexText}>
                          <ThemedText style={[styles.rowTitle, { color: colors.text }]}>{summary.title}</ThemedText>
                          <ThemedText tone="muted" style={styles.small}>
                            {summary.detail}
                          </ThemedText>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : null}
          </>
        )}
      </KeyboardAvoidingScreen>

      {formOpen && !pending ? (
        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: footerBottom },
          ]}>
          {/* Say why Send is off once either field has been touched. */}
          {problem && (reason.length > 0 || amountTouched) ? (
            <ThemedText tone="muted" style={[styles.small, styles.centered]}>
              {problem}
            </ThemedText>
          ) : null}
          <PrimaryButton
            testID="credit-request-send"
            icon="send"
            label="Send request"
            loading={submitting}
            disabled={Boolean(problem) || submitting}
            onPress={() => void submit()}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexText: { flex: 1, gap: 2 },
  content: { gap: 10, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24 },
  intro: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', marginTop: 8 },
  caption: { fontSize: 13, lineHeight: 18 },
  small: { fontSize: 12, lineHeight: 16 },
  centered: { textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  message: { alignItems: 'center', gap: 8, padding: 20 },
  retry: { paddingHorizontal: 16, alignSelf: 'flex-start' },
  fullWidth: { alignSelf: 'stretch', marginTop: 4 },
  pendingCard: { gap: 10, padding: 14 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  quote: { fontStyle: 'italic' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minWidth: 64, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 9, borderWidth: 1, borderRadius: 999 },
  chipLabel: { fontSize: 14, lineHeight: 18 },
  pressed: { opacity: 0.7 },
  amountInput: { height: 48, paddingHorizontal: 14, borderWidth: 1, borderRadius: 12, fontSize: 16 },
  reasonCard: { minHeight: 150, padding: 14 },
  reason: { flex: 1, minHeight: 104, padding: 0, fontSize: 15, lineHeight: 21 },
  counter: { alignSelf: 'flex-end', fontSize: 12, lineHeight: 16 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  footer: { gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EMILetterPicker } from '@/components/statements/EMILetterPicker';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { RevealScrollView } from '@/components/ui/RevealScrollView';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useEMILetter } from '@/hooks/use-emi-letter';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { addEMIPlanLetter, letterIsComplete, uploadEMILetter } from '@/lib/emi-letter';
import { firstName } from '@/lib/emi-payer';
import type { EMIPlan } from '@/lib/emi-plans';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';
import { formatDisplayDate } from '@/lib/statement-dates';

/**
 * Puts the bank's letter on an EMI that is already in Finnri: only kept, which
 * is free, or also read, so the months still to come match the bank's.
 */
export function EMILetterSheet({
  plan,
  visible,
  readCredits,
  onClose,
  onSaved,
}: {
  plan: EMIPlan;
  visible: boolean;
  /** AI credits a read costs; unknown hides the price. */
  readCredits?: number;
  onClose: () => void;
  onSaved: (plan: EMIPlan) => void;
}) {
  const { colors } = useThemeTokens();
  const { token } = useAuthStore();
  const insets = useSafeAreaInsets();
  const bottom = useBottomInset(24);
  const letter = useEMILetter();
  const { source, read, isReading, reset } = letter;
  const [saving, setSaving] = useState<'keep' | 'update' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    reset();
    setError(null);
  }, [visible, reset]);

  const usable = read && letterIsComplete(read) ? read : null;
  const wrongLength = Boolean(usable && usable.tenure_months !== plan.tenure_months);
  const payer = plan.payer?.status === 'accepted' ? firstName(plan.payer.friend_name) : null;

  const save = async (how: 'keep' | 'update') => {
    if (!token || !source || saving) return;
    setSaving(how);
    setError(null);
    try {
      const files = await uploadEMILetter(token, source);
      const next = await addEMIPlanLetter(token, plan.id, files, how === 'update' && usable ? usable : undefined);
      haptics.saved();
      onSaved(next);
    } catch (saveError) {
      haptics.rejected();
      setError(getFriendlyErrorMessage(saveError, 'Unable to save that letter right now.'));
    } finally {
      setSaving(null);
    }
  };

  return (
    <AnimatedBottomSheet
      visible={visible}
      onClose={() => {
        if (!saving) onClose();
      }}
      avoidKeyboard
      containerStyle={{ paddingTop: insets.top }}>
      <View
        testID="emi-letter-sheet"
        style={[
          styles.sheet,
          { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: bottom },
        ]}>
        <View style={styles.head}>
          <ThemedText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Bank’s EMI letter
          </ThemedText>
          <SheetCloseButton onPress={onClose} />
        </View>
        <ThemedText style={[styles.note, { color: colors.muted }]}>{plan.title}</ThemedText>
        {error ? <ErrorBanner message={error} style={{ marginTop: 12 }} /> : null}

        <RevealScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 1, marginTop: 16 }}>
          <EMILetterPicker
            letter={letter}
            readOnPick={false}
            onLeave={onClose}
            hint={
              source
                ? plan.status !== 'active'
                  ? 'It stays with this EMI as a record. Free.'
                  : 'Keep it as a record for free, or let Finnri read it and match the months to it.'
                : 'Any bank’s letter works. It stays with this EMI and only you can open it.'
            }
          />
          {usable ? (
            <View style={[styles.result, { backgroundColor: colors.secondary }]}>
              <ThemedText style={[styles.resultTitle, { color: colors.text }]}>
                {formatMoney(usable.principal)} over {usable.tenure_months} months
              </ThemedText>
              <ThemedText style={[styles.note, { color: colors.muted }]}>
                {`First EMI ${formatMoney(usable.schedule[0].amount + usable.fee_with_gst)} on ${formatDisplayDate(usable.schedule[0].date)}` +
                  (usable.fee_with_gst > 0 ? `, with the ${formatMoney(usable.fee_with_gst)} fee` : '')}
              </ThemedText>
              <ThemedText style={[styles.note, { color: colors.text, marginTop: 8 }]}>
                {wrongLength
                  ? `This EMI is set up for ${plan.tenure_months} months, so its months can’t be changed from this letter. You can still keep the letter.`
                  : `Months your card already billed stay as they are.${payer ? ` If what ${payer} pays changes, they are told.` : ''}`}
              </ThemedText>
            </View>
          ) : null}
        </RevealScrollView>

        {source ? (
          <View style={styles.actions}>
            {plan.status !== 'active' ? null : usable ? (
              wrongLength ? null : (
                <PrimaryButton
                  label="Update the months"
                  loading={saving === 'update'}
                  disabled={Boolean(saving)}
                  onPress={() => void save('update')}
                />
              )
            ) : (
              <PrimaryButton
                label={`Read it and match the months${readCredits ? ` · ${readCredits} credits` : ''}`}
                loading={isReading}
                disabled={isReading || Boolean(saving) || letter.needsPassword}
                onPress={() => void letter.readSource(source)}
              />
            )}
            <Button
              variant="outline"
              height={48}
              label="Only keep the letter"
              loading={saving === 'keep'}
              disabled={isReading || Boolean(saving)}
              onPress={() => void save('keep')}
            />
          </View>
        ) : null}
      </View>
    </AnimatedBottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 20,
    flexShrink: 1,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: Fonts.title, fontSize: 20, lineHeight: 28 },
  note: { fontFamily: Fonts.body, fontSize: 12, lineHeight: 17 },
  result: { marginTop: 16, borderRadius: 20, padding: 16 },
  resultTitle: { fontFamily: Fonts.title, fontSize: 15, lineHeight: 20, marginBottom: 2 },
  actions: { marginTop: 20, gap: 10 },
});

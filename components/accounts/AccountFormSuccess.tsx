import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AccountSketch } from '@/components/accounts/AccountSketch';
import { SetupChecklist } from '@/components/accounts/SetupChecklist';
import { SketchCard } from '@/components/cards/SketchCard';
import { SettingsRow } from '@/components/profile/SettingsRow';
import { ThemedText } from '@/components/themed-text';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  accountSketchLines,
  artForAccount,
  getAccountSetupItems,
  setupInlineField,
  type AccountSetupItem,
} from '@/lib/account-display';
import { cardArtFor, cardBankName, cardNetworkLabel } from '@/lib/card-art';
import { isDrawnCard } from '@/lib/card-list';
import { typeOptions } from '@/lib/account-form';
import { Account, normalizeAccountType, paymentModeForAccountType, type AccountType } from '@/lib/accounts';

type AccountFormSuccessProps = {
  /** P62: saves one missing detail and shows the account as it now is. */
  onSaveDetail?: (item: AccountSetupItem, value: string) => Promise<void>;
  createdAccount: Account | null;
  handleSetCreatedDefault: (on: boolean) => Promise<void>;
  /** The account that was the default before this one, if any: off hands it back. */
  previousDefaultName?: string | null;
  /**
   * The API keeps one default per payment method and lets one be turned off
   * with nothing to hand it back to. False against an older API.
   */
  defaultPerMethod?: boolean;
  /**
   * A bank account just added: the two ways people pay from one, each a tap
   * (audit F2). Absent when linking is not available.
   */
  waysToPay?: {
    upiAdded: boolean;
    debitCardAdded: boolean;
    onAddUpi: () => void;
    onAddDebitCard: () => void;
  };
  isSaving: boolean;
  /** Every account, so a linked card's drawing can say what it pays from. */
  accounts?: Account[];
  name: string;
  resetNewAccountForm: () => void;
  saveError: string | null;
  selectedType: AccountType;
};

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four'];

/**
 * The step after an account is saved (board R5-AcctAdded): what was added,
 * the details still worth filling in, whether it is the default, and where to
 * go next. Its buttons were a hard-coded purple in every mood, with white text
 * on the orange one; they are the app's primary and outline buttons now.
 */
export function AccountFormSuccess({
  createdAccount,
  handleSetCreatedDefault,
  previousDefaultName = null,
  defaultPerMethod = false,
  waysToPay,
  isSaving,
  accounts = [],
  name,
  resetNewAccountForm,
  saveError,
  selectedType,
  onSaveDetail,
}: AccountFormSuccessProps) {
  const { colors } = useThemeTokens();
  const accountType = normalizeAccountType(createdAccount?.type ?? selectedType);
  const accountName = createdAccount?.name ?? name.trim();
  const visual = typeOptions.find((option) => option.key === accountType) ?? typeOptions[6];
  const setupItems = createdAccount ? getAccountSetupItems(createdAccount) : [];
  const missing = setupItems.filter((item) => !item.complete).length;
  const method = paymentModeForAccountType(accountType);

  return (
    <>
      <View style={styles.header}>
        <PressableView
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={styles.close}
          pressedStyle={styles.pressed}>
          <MaterialCommunityIcons name="close" size={22} color={colors.text} />
        </PressableView>
      </View>

      <ScrollView
        // A setup row's Save must save on the first tap, keyboard up (P62).
        keyboardShouldPersistTaps="handled"
        style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View>
            {/* The account as its drawn object (audit F3); the type's icon
                until the server has answered. */}
            {createdAccount && isDrawnCard(createdAccount) ? (
              <SketchCard
                testID="account-added-art"
                art={cardArtFor(createdAccount)}
                bank={cardBankName(createdAccount.provider_id, createdAccount.provider, createdAccount.name)}
                product={createdAccount.card_product?.name}
                last4={createdAccount.last4 || undefined}
                network={cardNetworkLabel(createdAccount.card_network)}
                width={cardArtFor(createdAccount).portrait ? 140 : 240}
              />
            ) : createdAccount ? (
              <AccountSketch
                testID="account-added-art"
                art={artForAccount(createdAccount)}
                {...accountSketchLines(createdAccount, accounts, { withFigure: false })}
                width={240}
              />
            ) : (
              <View style={[styles.tile, { backgroundColor: visual.bgColor }]}>
                <MaterialCommunityIcons name={visual.icon} size={30} color={visual.color} />
              </View>
            )}
            <View style={[styles.badge, { backgroundColor: colors.positive, borderColor: colors.background }]}>
              <MaterialCommunityIcons name="check" size={14} color="#FFFFFF" />
            </View>
          </View>
          <ThemedText accessibilityRole="header" numberOfLines={2} style={[styles.title, { color: colors.text }]}>
            {`${accountName} added`}
          </ThemedText>
          <ThemedText tone="muted" style={styles.lede}>
            Finnri will use it whenever a payment matches.
          </ThemedText>
        </View>

        {/* A card's statement fills in what the form left blank — limit,
            statement day, due day — and its rows are checked against what is
            already logged, so this is the quickest way to finish the setup. */}
        {createdAccount && accountType === 'credit_card' ? (
          <View style={[styles.card, styles.block, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingsRow
              testID="account-success-add-statement"
              icon="file-document-outline"
              title="Add your latest statement"
              subtitle="Fills in the limit and dates, then adds only the transactions you haven't logged"
              onPress={() =>
                router.replace({
                  pathname: '/accounts/[id]',
                  params: { id: String(createdAccount.id), add: 'statement' },
                })
              }
            />
          </View>
        ) : null}

        {createdAccount && missing > 0 ? (
          <SetupChecklist
            title={`${COUNT_WORDS[missing] ?? missing} detail${missing === 1 ? '' : 's'} left`}
            items={setupItems}
            onAdd={() =>
              router.replace({
                pathname: '/accounts/manage',
                params: { id: String(createdAccount.id), focus: 'details' },
              })
            }
            // P62 (board R5-AcctAdded-Proposals): fill a detail in right here.
            inlineFieldFor={onSaveDetail ? (item) => setupInlineField(createdAccount, item) : undefined}
            onSaveInline={onSaveDetail}
            style={accountType === 'credit_card' ? styles.gap : styles.block}
          />
        ) : null}

        {createdAccount && waysToPay ? (
          <>
            <ThemedText tone="muted" style={styles.sectionLabel}>
              How you pay from it
            </ThemedText>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <SettingsRow
                testID="account-success-add-upi"
                icon="qrcode-scan"
                title={waysToPay.upiAdded ? 'UPI added' : 'I pay by UPI from it'}
                subtitle={
                  waysToPay.upiAdded
                    ? 'Pick UPI when you log, and it comes off this account'
                    : 'GPay, PhonePe or any app. One tap adds it.'
                }
                // Greyed only while saving; once added it is a plain statement.
                disabled={!waysToPay.upiAdded && isSaving}
                onPress={waysToPay.upiAdded ? undefined : waysToPay.onAddUpi}
                accessory={
                  waysToPay.upiAdded ? (
                    <MaterialCommunityIcons name="check" size={20} color={colors.positive} />
                  ) : undefined
                }
              />
              <SettingsRow
                testID="account-success-add-debit-card"
                divider
                icon="credit-card-chip-outline"
                title={waysToPay.debitCardAdded ? 'Add another debit card' : 'Add its debit card'}
                subtitle="Card spends come off this account"
                disabled={isSaving}
                onPress={waysToPay.onAddDebitCard}
              />
            </View>
          </>
        ) : null}

        {createdAccount ? (
          <View style={[styles.card, styles.gap, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingsRow
              icon="star-outline"
              title="Make it my default account"
              subtitle={
                // Two lines fit on a phone, so each state says one thing.
                !createdAccount.is_default
                  ? defaultPerMethod && method
                    ? `Picked first when you pay by ${method}`
                    : 'Used first when a payment could match more than one'
                  : previousDefaultName
                    ? `Turn off to go back to ${previousDefaultName}`
                    : defaultPerMethod && method
                      ? `Picked first when you pay by ${method}`
                      : 'Your only default so far'
              }
              accessory={
                <HapticSwitch
                  testID="account-success-default"
                  value={Boolean(createdAccount.is_default)}
                  // A real switch (2 Dec device pass: it turned on and locked).
                  // Off hands the default back; with nobody to hand it to, it
                  // stays on and says why.
                  disabled={
                    isSaving ||
                    (Boolean(createdAccount.is_default) && !previousDefaultName && !defaultPerMethod)
                  }
                  onValueChange={(on) => void handleSetCreatedDefault(on)}
                  accessibilityLabel="Make it my default account"
                />
              }
            />
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: colors.background }]}>
        {saveError ? (
          <ThemedText tone="negative" style={styles.error}>
            {saveError}
          </ThemedText>
        ) : null}
        {createdAccount ? (
          <PrimaryButton
            label="View account"
            height={50}
            onPress={() =>
              router.replace({
                pathname: '/accounts/[id]',
                params: { id: String(createdAccount.id) },
              })
            }
          />
        ) : null}
        <Button variant="outline" label="Add another account" height={48} onPress={resetNewAccountForm} />
        <PressableView
          accessibilityRole="button"
          onPress={() => router.back()}
          style={styles.done}
          pressedStyle={styles.pressed}>
          <ThemedText style={[styles.doneLabel, { color: colors.text }]}>Done</ThemedText>
        </PressableView>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  hero: {
    alignItems: 'center',
    marginTop: 24,
    marginHorizontal: 8,
  },
  tile: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 18,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  lede: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  block: {
    marginTop: 28,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  gap: {
    marginTop: 12,
  },
  sectionLabel: {
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 4,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  footer: {
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 20,
  },
  error: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  done: {
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
});

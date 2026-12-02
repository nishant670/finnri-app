import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { mixHex, withAlpha } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { AccountType, CreditKind } from '@/lib/accounts';
import { categoryTile } from '@/lib/categories';
import { typeOptions, type ACCOUNT_DETAIL_COPY, type ProviderOption } from '@/lib/account-form';
import { styles as formStyles } from './account-form-styles';

type TypeChip = { type: AccountType; creditKind?: CreditKind; label: string };

/** Once a type is chosen it can still be changed here: every type, in one row. */
const MAIN_CHIPS: TypeChip[] = [
  { type: 'bank', label: 'Bank' },
  { type: 'credit_card', label: 'Credit card' },
  { type: 'upi', label: 'UPI' },
  { type: 'wallet', label: 'Wallet' },
  { type: 'cash', label: 'Cash' },
];
const MORE_CHIPS: TypeChip[] = [
  { type: 'debit_card', label: 'Debit card' },
  { type: 'credit_card', creditKind: 'pay_later', label: 'Pay later' },
  { type: 'other', label: 'Other' },
];

const chipId = ({ type, creditKind }: TypeChip) => creditKind || type;

type TypeTile = TypeChip & { line: string };

/**
 * Every type, grouped by what it is to the user's money. The line under each
 * is there so nobody has to guess what "Debit card" or "Pay later" means here.
 */
const TYPE_GROUPS: { title: string; tiles: TypeTile[] }[] = [
  {
    title: 'Where your money sits',
    tiles: [
      { type: 'bank', label: 'Bank', line: 'Savings or current account' },
      { type: 'wallet', label: 'Wallet', line: 'Paytm, Pluxee, Amazon Pay' },
      { type: 'cash', label: 'Cash', line: 'What you carry' },
    ],
  },
  {
    title: 'How you pay from your bank',
    tiles: [
      { type: 'upi', label: 'UPI', line: 'GPay, PhonePe, any app' },
      { type: 'debit_card', label: 'Debit card', line: "Your bank's card" },
    ],
  },
  {
    title: 'Money you borrow',
    tiles: [
      { type: 'credit_card', label: 'Credit card', line: 'Its picture, bill and due date' },
      { type: 'credit_card', creditKind: 'pay_later', label: 'Pay later', line: 'LazyPay, Simpl, CRED flash' },
    ],
  },
  {
    title: 'Something else',
    tiles: [{ type: 'other', label: 'Other', line: 'Anything that fits none of these' }],
  },
];

/**
 * The first screen of Add an account: every type as a tile, filling the
 * screen. It was five chips in a row over an empty page, with three types
 * off-screen behind a scroll and a More chip (2 Dec device pass).
 */
export function AccountTypeGrid({
  typeError,
  onSelect,
}: {
  typeError: string | null;
  onSelect: (type: AccountType, kind: CreditKind) => void;
}) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Account type">
      <ThemedText testID="account-type-prompt" tone="muted" style={sheetStyles.gridLede}>
        Pick one to see what to fill in.
      </ThemedText>
      {typeError ? <ThemedText style={formStyles.errorText}>{typeError}</ThemedText> : null}
      {TYPE_GROUPS.map((group) => (
        <View key={group.title} style={sheetStyles.group}>
          <ThemedText tone="muted" style={sheetStyles.groupTitle}>
            {group.title}
          </ThemedText>
          <View style={sheetStyles.grid}>
            {group.tiles.map((item) => {
              const option = typeOptions.find(
                (candidate) =>
                  candidate.key === item.type && (candidate.creditKind ?? '') === (item.creditKind ?? '')
              );
              if (!option) return null;
              const tile = categoryTile(
                { color: option.color, bgColor: mixHex('#FFFFFF', option.color, 0.14) },
                themeTokens.mode
              );
              return (
                <PressableView
                  key={chipId(item)}
                  testID={`account-type-${chipId(item)}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: false }}
                  accessibilityLabel={`${item.label}. ${item.line}`}
                  onPress={() => onSelect(item.type, item.creditKind ?? '')}
                  style={[sheetStyles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}
                  pressedStyle={sheetStyles.pressed}>
                  <View style={[sheetStyles.tileIcon, { backgroundColor: tile.background }]}>
                    <MaterialCommunityIcons name={option.icon} size={22} color={tile.foreground} />
                  </View>
                  <ThemedText numberOfLines={1} style={[sheetStyles.tileLabel, { color: theme.text }]}>
                    {item.label}
                  </ThemedText>
                  <ThemedText tone="muted" numberOfLines={2} style={sheetStyles.tileLine}>
                    {item.line}
                  </ThemedText>
                </PressableView>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

export function AccountTypeChips({
  selectedType,
  creditKind,
  typeError,
  onSelect,
}: {
  /** null until the person picks one: a fresh Add has no type yet. */
  selectedType: AccountType | null;
  creditKind: CreditKind;
  typeError: string | null;
  onSelect: (type: AccountType, kind: CreditKind) => void;
}) {
  const theme = useThemeTokens().colors;
  const rowRef = useRef<ScrollView>(null);

  const isSelected = (chip: TypeChip) =>
    chip.type === selectedType && (chip.creditKind ?? '') === creditKind;

  const chip = (item: TypeChip) => {
    const selected = isSelected(item);
    const option = typeOptions.find(
      (candidate) =>
        candidate.key === item.type && (candidate.creditKind ?? '') === (item.creditKind ?? '')
    );
    if (!option) return null;
    return (
      <PressableView
        key={chipId(item)}
        testID={`account-type-${chipId(item)}`}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        onLayout={
          selected
            ? (event) =>
                rowRef.current?.scrollTo({
                  x: Math.max(0, event.nativeEvent.layout.x - 24),
                  animated: false,
                })
            : undefined
        }
        onPress={() => onSelect(item.type, item.creditKind ?? '')}
        style={[
          sheetStyles.chip,
          {
            backgroundColor: selected ? theme.selectedFill : theme.card,
            borderColor: selected ? theme.selectedBorder : theme.border,
          },
        ]}
        pressedStyle={sheetStyles.pressed}>
        <ThemedText
          style={[sheetStyles.chipLabel, { color: theme.text, fontWeight: selected ? '700' : '500' }]}>
          {item.label}
        </ThemedText>
      </PressableView>
    );
  };

  return (
    <View>
      <ThemedText style={[sheetStyles.label, { color: theme.text }]}>What is it?</ThemedText>
      <ScrollView
        ref={rowRef}
        horizontal
        accessibilityRole="radiogroup"
        accessibilityLabel="Account type"
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={sheetStyles.chips}>
        {MAIN_CHIPS.map((item) => chip(item))}
        {MORE_CHIPS.map((item) => chip(item))}
      </ScrollView>
      {typeError ? <ThemedText style={formStyles.errorText}>{typeError}</ThemedText> : null}
    </View>
  );
}

type AccountIdentityFieldsProps = {
  detailCopy: (typeof ACCOUNT_DETAIL_COPY)[AccountType];
  /** What the name's helper line calls this account. */
  noun: string;
  filteredIssuers: ProviderOption[];
  issuerIcon?: ProviderOption['icon'];
  issuerQuery: string;
  last4: string;
  name: string;
  /** The name is still Finnri's suggestion, so the field says so. */
  nameIsSuggested: boolean;
  onChangeName: (value: string) => void;
  selectProvider: (provider: ProviderOption) => void;
  setIssuerQuery: Dispatch<SetStateAction<string>>;
  setSelectedIssuer: Dispatch<SetStateAction<ProviderOption | null>>;
  setShowIssuerResults: Dispatch<SetStateAction<boolean>>;
  showIssuerResults: boolean;
  isDigitsIdentifier: boolean;
  updateIdentifier: (value: string) => void;
  /** A credit card's product step, between the bank and the last 4 digits. */
  afterProvider?: ReactNode;
  /** A credit card's network, after its last 4 digits. */
  afterIdentifier?: ReactNode;
};

/**
 * What tells this account apart, each field under its own label: which one it
 * is, its last digits, then the name, which fills itself in from those two.
 * The name used to sit straight under the type chips with no label, and read
 * as part of them.
 */
export function AccountIdentityFields({
  detailCopy,
  noun,
  filteredIssuers,
  issuerIcon,
  issuerQuery,
  last4,
  name,
  nameIsSuggested,
  onChangeName,
  selectProvider,
  setIssuerQuery,
  setSelectedIssuer,
  setShowIssuerResults,
  showIssuerResults,
  isDigitsIdentifier,
  updateIdentifier,
  afterProvider,
  afterIdentifier,
}: AccountIdentityFieldsProps) {
  const theme = useThemeTokens().colors;
  const fieldColors = { backgroundColor: theme.card, borderColor: theme.border };
  const closeIssuers = () => setShowIssuerResults(false);

  return (
    <View>
      {detailCopy.providerQuestion ? (
        <View style={sheetStyles.field}>
          <ThemedText style={[sheetStyles.label, { color: theme.text }]}>
            {detailCopy.providerQuestion}
          </ThemedText>
          <View style={[sheetStyles.input, sheetStyles.inputRow, fieldColors]}>
            {issuerIcon ? (
              <MaterialCommunityIcons name={issuerIcon} size={20} color={theme.text} />
            ) : null}
            <TextInput
              accessibilityLabel={detailCopy.providerQuestion}
              value={issuerQuery}
              onChangeText={(text) => {
                setIssuerQuery(text);
                setSelectedIssuer(null);
                setShowIssuerResults(true);
              }}
              onFocus={() => setShowIssuerResults(true)}
              placeholder={detailCopy.providerPlaceholder}
              placeholderTextColor={theme.muted}
              style={[sheetStyles.inputText, { color: theme.text }]}
            />
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={showIssuerResults ? 'Hide the list' : 'Show the list'}
              accessibilityState={{ expanded: showIssuerResults }}
              hitSlop={12}
              onPress={() => setShowIssuerResults((open) => !open)}
              pressedStyle={sheetStyles.pressed}>
              <MaterialCommunityIcons
                name={showIssuerResults ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={withAlpha(theme.text, 0.6)}
              />
            </PressableView>
          </View>
          {showIssuerResults && filteredIssuers.length > 0 ? (
            <View style={[sheetStyles.results, fieldColors]}>
              {filteredIssuers.map((item, index) => (
                <PressableView
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => selectProvider(item)}
                  style={[
                    sheetStyles.result,
                    index > 0 && { borderTopWidth: 1, borderTopColor: theme.border },
                  ]}
                  pressedStyle={sheetStyles.pressed}>
                  <MaterialCommunityIcons name={item.icon} size={18} color={theme.text} />
                  <ThemedText numberOfLines={1} style={[sheetStyles.resultText, { color: theme.text }]}>
                    {item.name}
                  </ThemedText>
                </PressableView>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {afterProvider}

      {detailCopy.identifierLabel ? (
        <View style={sheetStyles.field}>
          <ThemedText style={[sheetStyles.label, { color: theme.text }]}>
            {detailCopy.identifierLabel}
          </ThemedText>
          <TextInput
            accessibilityLabel={detailCopy.identifierLabel}
            value={last4}
            onChangeText={updateIdentifier}
            onFocus={closeIssuers}
            placeholder={detailCopy.identifierPlaceholder}
            placeholderTextColor={theme.muted}
            keyboardType={isDigitsIdentifier ? 'number-pad' : 'default'}
            autoCapitalize="none"
            style={[sheetStyles.input, sheetStyles.inputText, fieldColors, { color: theme.text }]}
          />
        </View>
      ) : null}

      {afterIdentifier}

      <View style={sheetStyles.field}>
        <ThemedText style={[sheetStyles.label, { color: theme.text }]}>Name</ThemedText>
        <TextInput
          accessibilityLabel="Account name"
          value={name}
          onChangeText={onChangeName}
          onFocus={closeIssuers}
          selectTextOnFocus={nameIsSuggested}
          placeholder="Salary account"
          placeholderTextColor={theme.muted}
          style={[sheetStyles.input, sheetStyles.inputText, fieldColors, { color: theme.text }]}
        />
        {nameIsSuggested ? (
          <ThemedText tone="muted" style={sheetStyles.helper}>
            {`Filled in for you. Change it to what you call this ${noun}.`}
          </ThemedText>
        ) : null}
      </View>
    </View>
  );
}

const sheetStyles = StyleSheet.create({
  field: {
    marginTop: 16,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    marginBottom: 8,
  },
  gridLede: {
    fontSize: 14,
    lineHeight: 20,
  },
  group: {
    marginTop: 18,
  },
  groupTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 112,
    gap: 2,
    padding: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  tileLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  tileLine: {
    fontSize: 12,
    lineHeight: 16,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 20,
  },
  chipLabel: {
    fontSize: 14,
    lineHeight: 18,
  },
  input: {
    height: 52,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 14,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputText: {
    flexGrow: 1,
    flexShrink: 1,
    fontSize: 16,
  },
  helper: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
    marginHorizontal: 2,
  },
  results: {
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  result: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  resultText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  pressed: {
    opacity: 0.7,
  },
});

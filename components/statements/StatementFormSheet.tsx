import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { cssInterop } from 'nativewind';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import type { Account } from '@/lib/accounts';
import {
  defaultDueDate,
  defaultStatementDate,
  formatDisplayDate,
  fromISODate,
  parseAmountInput,
  statementDateProblem,
  toISODate,
} from '@/lib/statement-dates';
import {
  StatementApiError,
  statementUploadErrorMessage,
  type CardStatementPayload,
  type StatementRead,
  type StatementUploadSource,
} from '@/lib/statements';

const TText = cssInterop(ThemedText, { className: 'style' });

/** The server's batch limit for statement screenshots. */
const MAX_STATEMENT_SCREENSHOTS = 8;

/**
 * Entering the bill.
 *
 * All four fields are prefilled from what the card already knows, because the
 * user is holding a statement and retyping what Finnri could have worked out
 * is friction for nothing. All four stay editable, because banks shift dates
 * for weekends and holidays and the paper in their hand wins.
 */
export function StatementFormSheet({
  visible,
  card,
  initial,
  submitting,
  error,
  onClose,
  onSubmit,
  screenshotsLocked = false,
  onSeePlans,
  onReadSource,
  prices,
}: {
  visible: boolean;
  card: Account;
  /** Editing an existing bill; omitted when adding a new one. */
  initial?: { statement_date: string; due_date: string; total_due: number; minimum_due: number };
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  /**
   * What was read from a picked statement, if anything, comes along with the
   * bill: the caller saves the bill, then opens the statement check with the
   * rows and the card updates.
   */
  onSubmit: (payload: CardStatementPayload, read?: StatementRead) => void;
  /**
   * Reads a picked file into a summary, rows and card updates without saving
   * anything. Without it the sheet offers no upload.
   */
  onReadSource?: (source: StatementUploadSource, password?: string) => Promise<StatementRead>;
  /** Reading screenshots needs a paid plan; PDFs never do. */
  screenshotsLocked?: boolean;
  onSeePlans?: () => void;
  /** AI credits each read costs, from billing status; unknown hides the price. */
  prices?: { pdf?: number; screenshots?: number };
}) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const sheetBottom = useBottomInset(32);
  const insets = useSafeAreaInsets();

  const [statementDate, setStatementDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [totalDue, setTotalDue] = useState('');
  const [minimumDue, setMinimumDue] = useState('');
  const [dueDateTouched, setDueDateTouched] = useState(false);
  const { pickDate } = useDatePicker();
  const [source, setSource] = useState<StatementUploadSource | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  // A refusal for credits, which the See plans link below the error answers.
  const [creditBlocked, setCreditBlocked] = useState(false);
  const [showScreenshotsLock, setShowScreenshotsLock] = useState(false);
  const [read, setRead] = useState<StatementRead | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  // A date the user has kept although a row read from the file disagrees.
  const [keptDate, setKeptDate] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const nextStatement = initial?.statement_date ?? defaultStatementDate(card.statement_day);
    setStatementDate(nextStatement);
    setDueDate(initial?.due_date ?? defaultDueDate(nextStatement, card.due_day));
    setTotalDue(initial?.total_due ? String(initial.total_due) : '');
    setMinimumDue(initial?.minimum_due ? String(initial.minimum_due) : '');
    setDueDateTouched(Boolean(initial));
    setSource(null);
    setSourceError(null);
    setCreditBlocked(false);
    setShowScreenshotsLock(false);
    setRead(null);
    setIsReading(false);
    setNeedsPassword(false);
    setPassword('');
    setKeptDate(null);
  }, [visible, initial, card.statement_day, card.due_day]);

  // Moving the statement date carries the due date with it, until the user
  // sets one themselves — after which their choice is left alone.
  const handleStatementDate = (next: string) => {
    setStatementDate(next);
    if (!dueDateTouched) setDueDate(defaultDueDate(next, card.due_day));
  };

  const total = parseAmountInput(totalDue);
  const minimum = parseAmountInput(minimumDue);

  // Refused until the user says otherwise: a row can be misread, and the bank's
  // paper wins over the reading of it.
  const dateProblem =
    read && keptDate !== statementDate ? statementDateProblem(statementDate, read.lines) : null;

  const validationError = useMemo(() => {
    if (dateProblem) return dateProblem;
    if (!totalDue.trim()) return null;
    if (total <= 0) return 'Enter the total on your statement.';
    if (minimum > total) return 'The minimum due cannot be more than the total.';
    if (fromISODate(dueDate) <= fromISODate(statementDate)) {
      return 'The due date has to be after the statement date.';
    }
    return null;
  }, [totalDue, total, minimum, dueDate, statementDate, dateProblem]);

  const canSubmit = total > 0 && !validationError && !submitting && !isReading;

  /**
   * Reads the picked file and fills the form from what the statement prints.
   * Every prefilled value stays editable — the bank's paper wins over the
   * reading of it.
   */
  const readSource = async (picked: StatementUploadSource, filePassword?: string) => {
    if (!onReadSource) return;
    setIsReading(true);
    setSourceError(null);
    setCreditBlocked(false);
    try {
      const result = await onReadSource(picked, filePassword);
      setRead(result);
      setKeptDate(null);
      setNeedsPassword(false);
      // The password is not kept a moment longer than the request needed it.
      setPassword('');
      const { summary } = result;
      if (summary.statement_date) setStatementDate(summary.statement_date);
      if (summary.due_date) {
        setDueDate(summary.due_date);
        setDueDateTouched(true);
      } else if (summary.statement_date) {
        setDueDate(defaultDueDate(summary.statement_date, card.due_day));
      }
      if (summary.total_due != null) setTotalDue(String(summary.total_due));
      if (summary.minimum_due != null) setMinimumDue(String(summary.minimum_due));
    } catch (readError) {
      const code = readError instanceof StatementApiError ? readError.code : undefined;
      setNeedsPassword(
        code === 'statement_password_required' || code === 'statement_password_incorrect'
      );
      setCreditBlocked(
        code === 'insufficient_ai_credits' ||
          code === 'daily_ai_limit_reached' ||
          code === 'feature_locked'
      );
      setSourceError(statementUploadErrorMessage(code, picked.kind));
    } finally {
      setIsReading(false);
    }
  };

  const clearSource = () => {
    setSource(null);
    setRead(null);
    setNeedsPassword(false);
    setPassword('');
    setSourceError(null);
  };

  const prefilled = read
    ? [
        read.summary.total_due != null && 'total',
        read.summary.minimum_due != null && 'minimum due',
        read.summary.statement_date && 'statement date',
        read.summary.due_date && 'due date',
      ].filter(Boolean)
    : [];

  const pickPDF = async () => {
    setSourceError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return;
      const picked: StatementUploadSource = {
        kind: 'pdf',
        uri: asset.uri,
        name: asset.name ?? 'statement.pdf',
      };
      setSource(picked);
      setRead(null);
      void readSource(picked);
    } catch {
      setSourceError('That file could not be opened. Please try again.');
    }
  };

  const pickScreenshots = async () => {
    setSourceError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'image/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      if (result.assets.length > MAX_STATEMENT_SCREENSHOTS) {
        setSourceError(`Choose up to ${MAX_STATEMENT_SCREENSHOTS} screenshots at a time.`);
        return;
      }
      const picked: StatementUploadSource = {
        kind: 'screenshots',
        files: result.assets.map((asset, index) => ({
          uri: asset.uri,
          name: asset.name ?? `statement-page-${index + 1}.jpg`,
          mimeType: asset.mimeType,
        })),
      };
      setSource(picked);
      setRead(null);
      void readSource(picked);
    } catch {
      setSourceError('Those screenshots could not be opened. Please try again.');
    }
  };

  const openPicker = async (which: 'statement' | 'due') => {
    const selected = await pickDate({
      title: which === 'statement' ? 'Statement date' : 'Due date',
      value: fromISODate(which === 'statement' ? statementDate : dueDate),
    });
    if (!selected) return;
    if (which === 'statement') handleStatementDate(toISODate(selected));
    else {
      setDueDate(toISODate(selected));
      setDueDateTouched(true);
    }
  };

  return (
    <AnimatedBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard
      // With the keyboard up the form is as tall as the screen: it stops below
      // the clock, and the fields scroll between the title and the button.
      containerStyle={{ paddingTop: insets.top }}>
      <View
        /*
         * The sheet paints its own surface. Without it the form floated on the
         * dimmed screen behind it — the backdrop was doing all the work and the
         * fields read as though they belonged to the page underneath.
         */
        className="rounded-t-[28px] border px-6 pt-5"
        style={{
          backgroundColor: theme.card,
          borderColor: theme.border,
          paddingBottom: sheetBottom,
          flexShrink: 1,
        }}>
        <View className="mb-5 flex-row items-center justify-between">
          <TText className="text-xl" style={{ fontFamily: Fonts.title, color: theme.text }}>
            {initial ? 'Edit statement' : 'Add statement'}
          </TText>
          <Pressable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            className="h-9 w-9 items-center justify-center rounded-full"
            style={{ backgroundColor: theme.secondary }}>
            <MaterialCommunityIcons name="close" size={18} color={theme.text} />
          </Pressable>
        </View>

        <ScrollView
          testID="statement-fields"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 1 }}>
          <TText className="mb-2 text-xs" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
            {card.name}
          </TText>

          {error && <ErrorBanner message={error} style={{ marginBottom: 12 }} />}

          {!initial && onReadSource && (
            <>
              <SheetLabel>Upload statement</SheetLabel>
              {source ? (
                <View
                  testID="statement-upload-picked"
                  className="h-14 flex-row items-center rounded-[18px] border px-4"
                  style={{ backgroundColor: theme.background, borderColor: theme.border }}>
                  <MaterialCommunityIcons
                    name={source.kind === 'pdf' ? 'file-pdf-box' : 'image-multiple-outline'}
                    size={20}
                    color={theme.accent}
                    style={{ marginRight: 8 }}
                  />
                  <TText
                    className="min-w-0 flex-1 text-sm"
                    numberOfLines={1}
                    style={{ fontFamily: Fonts.body, color: theme.text }}>
                    {source.kind === 'pdf'
                      ? source.name
                      : `${source.files.length} screenshot${source.files.length === 1 ? '' : 's'}`}
                  </TText>
                  {isReading ? (
                    <ActivityIndicator testID="statement-reading" color={theme.accent} />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove statement file"
                      onPress={clearSource}
                      hitSlop={8}>
                      <MaterialCommunityIcons name="close-circle" size={20} color="#94A3B8" />
                    </Pressable>
                  )}
                </View>
              ) : (
                <View className="flex-row gap-3">
                  <UploadChoice
                    testID="statement-upload-pdf"
                    icon="file-pdf-box"
                    label="PDF"
                    onPress={() => void pickPDF()}
                  />
                  <UploadChoice
                    testID="statement-upload-screenshots"
                    icon={screenshotsLocked ? 'lock-outline' : 'image-multiple-outline'}
                    label="Screenshots"
                    onPress={() => {
                      if (screenshotsLocked) {
                        setSourceError(null);
                        setShowScreenshotsLock(true);
                        return;
                      }
                      void pickScreenshots();
                    }}
                  />
                </View>
              )}
              {showScreenshotsLock && !source ? (
                <View testID="statement-screenshots-locked" className="mt-2 flex-row flex-wrap">
                  <TText className="text-[11px]" style={{ fontFamily: Fonts.body, color: '#7C8EA8' }}>
                    Reading screenshots needs a plan. A PDF works on every plan.{' '}
                  </TText>
                  {onSeePlans ? (
                    <Pressable accessibilityRole="link" onPress={onSeePlans} hitSlop={6}>
                      <TText
                        className="text-[11px]"
                        style={{ fontFamily: Fonts.title, color: theme.accentText }}>
                        See plans
                      </TText>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              {needsPassword && source?.kind === 'pdf' ? (
                <View testID="statement-password" className="mt-3 flex-row items-center gap-2">
                  <View
                    className="h-12 flex-1 flex-row items-center rounded-[16px] border px-4"
                    style={{ backgroundColor: theme.background, borderColor: theme.border }}>
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Statement password"
                      placeholderTextColor="#AAB7C6"
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      // A document key, not an account credential: never offered
                      // to a password manager.
                      autoComplete="off"
                      textContentType="none"
                      style={{ flex: 1, fontFamily: Fonts.body, fontSize: 15, color: theme.text }}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!password || isReading}
                    onPress={() => void readSource(source, password)}
                    className="h-12 items-center justify-center rounded-full px-5"
                    style={{ backgroundColor: password ? theme.accent : theme.secondary }}>
                    <TText
                      className="text-sm"
                      style={{ fontFamily: Fonts.title, color: password ? theme.onAccent : '#94A3B8' }}>
                      Open
                    </TText>
                  </Pressable>
                </View>
              ) : null}
              {read?.warnings.map((warning) => (
                <View
                  key={warning}
                  testID="statement-read-warning"
                  className="mt-3 flex-row items-start gap-2 rounded-[14px] px-3 py-2"
                  style={{ backgroundColor: themeTokens.mode === 'light' ? '#FFF7ED' : '#321C0E' }}>
                  <MaterialCommunityIcons name="alert-outline" size={16} color="#F97316" />
                  <TText
                    className="min-w-0 flex-1 text-xs"
                    style={{ fontFamily: Fonts.body, color: theme.text }}>
                    {warning}
                  </TText>
                </View>
              ))}
              <TText
                testID="statement-upload-hint"
                className="mt-2 text-[11px]"
                style={{ fontFamily: Fonts.body, color: sourceError ? '#EF4444' : '#7C8EA8' }}>
                {sourceError ??
                  (isReading
                    ? 'Reading your statement…'
                    : read
                      ? describeRead(read, prefilled)
                      : `Upload the bank’s PDF and Finnri fills this in, then checks every row against your entries. Statement text is read by an AI service${priceNote(prices)}; the file and any password are never stored.`)}
              </TText>
              {sourceError && creditBlocked && onSeePlans ? (
                <Pressable
                  testID="statement-credits-see-plans"
                  accessibilityRole="link"
                  onPress={onSeePlans}
                  hitSlop={6}
                  className="mt-1 self-start">
                  <TText className="text-[11px]" style={{ fontFamily: Fonts.title, color: theme.accentText }}>
                    See plans
                  </TText>
                </Pressable>
              ) : null}
            </>
          )}

          <SheetLabel>Total due</SheetLabel>
          <SheetInput
            value={totalDue}
            onChangeText={setTotalDue}
            placeholder="12,400"
            keyboardType="decimal-pad"
            icon="currency-inr"
            autoFocus={Boolean(initial)}
          />

          <SheetLabel>Minimum due (optional)</SheetLabel>
          <SheetInput
            value={minimumDue}
            onChangeText={setMinimumDue}
            placeholder="620"
            keyboardType="decimal-pad"
            icon="currency-inr"
          />

          <View className="flex-row gap-3">
            <View className="flex-1">
              <SheetLabel>Statement date</SheetLabel>
              <DateField value={statementDate} onPress={() => openPicker('statement')} />
            </View>
            <View className="flex-1">
              <SheetLabel>Due date</SheetLabel>
              <DateField value={dueDate} onPress={() => openPicker('due')} />
            </View>
          </View>

          {validationError && (
            <TText className="mt-3 text-xs" style={{ fontFamily: Fonts.body, color: '#EF4444' }}>
              {validationError}
            </TText>
          )}

          {dateProblem ? (
            <Pressable
              testID="statement-keep-date"
              accessibilityRole="button"
              onPress={() => setKeptDate(statementDate)}
              hitSlop={6}
              className="mt-1 self-start">
              <TText className="text-xs" style={{ fontFamily: Fonts.title, color: theme.accentText }}>
                My statement shows this date
              </TText>
            </Pressable>
          ) : null}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={() =>
            onSubmit(
              {
                statement_date: statementDate,
                // The printed period only describes the date it came with.
                ...(read?.summary.cycle_start && read.summary.statement_date === statementDate
                  ? { cycle_start: read.summary.cycle_start }
                  : {}),
                due_date: dueDate,
                total_due: total,
                minimum_due: minimum,
              },
              read ?? undefined
            )
          }
          className="mt-6 h-14 flex-row items-center justify-center gap-2 rounded-full"
          style={{ backgroundColor: canSubmit ? theme.accent : theme.secondary }}>
          {submitting ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <TText
              className="text-base"
              style={{
                fontFamily: Fonts.title,
                color: canSubmit ? theme.onAccent : '#94A3B8',
              }}>
              {initial ? 'Save changes' : read ? 'Add & check statement' : 'Add statement'}
            </TText>
          )}
        </Pressable>
      </View>
    </AnimatedBottomSheet>
  );
}

export function SheetLabel({ children }: { children: React.ReactNode }) {
  return (
    <TText
      className="mb-2 mt-4 text-xs uppercase"
      style={{ fontFamily: Fonts.title, color: '#8EA0B8', letterSpacing: 1.1 }}>
      {children}
    </TText>
  );
}

export function SheetInput({
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  icon,
  autoFocus = false,
}: {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad';
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  autoFocus?: boolean;
}) {
  const theme = useThemeTokens().colors;
  return (
    <View
      className="h-14 flex-row items-center rounded-[18px] border px-4"
      style={{ backgroundColor: theme.background, borderColor: theme.border }}>
      {icon && (
        <MaterialCommunityIcons
          name={icon}
          size={20}
          color={theme.accent}
          style={{ marginRight: 8 }}
        />
      )}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#AAB7C6"
        keyboardType={keyboardType}
        autoFocus={autoFocus}
        style={{ flex: 1, fontFamily: Fonts.body, fontSize: 16, color: theme.text }}
      />
    </View>
  );
}

export function DateField({ value, onPress }: { value: string; onPress: () => void }) {
  const theme = useThemeTokens().colors;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="h-14 flex-row items-center rounded-[18px] border px-4"
      style={{ backgroundColor: theme.background, borderColor: theme.border }}>
      <MaterialCommunityIcons
        name="calendar-outline"
        size={18}
        color={theme.accent}
        style={{ marginRight: 8 }}
      />
      <TText
        className="min-w-0 flex-1 text-sm"
        numberOfLines={1}
        style={{ fontFamily: Fonts.body, color: theme.text }}>
        {value ? formatDisplayDate(value) : 'Pick a date'}
      </TText>
    </Pressable>
  );
}

export function UploadChoice({
  testID,
  icon,
  label,
  what = 'statement',
  onPress,
}: {
  testID: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  /** What is being uploaded, for a screen reader. */
  what?: string;
  onPress: () => void;
}) {
  const theme = useThemeTokens().colors;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Upload ${what} ${label}`}
      onPress={onPress}
      className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-[18px] border"
      style={{ backgroundColor: theme.background, borderColor: theme.border }}>
      <MaterialCommunityIcons name={icon} size={20} color={theme.accent} />
      <TText className="text-sm" style={{ fontFamily: Fonts.title, color: theme.text }}>
        {label}
      </TText>
    </Pressable>
  );
}

/** ` (PDF 50 credits, screenshots 100)`, or nothing while prices are unknown. */
function priceNote(prices?: { pdf?: number; screenshots?: number }): string {
  const parts = [
    prices?.pdf ? `PDF ${prices.pdf} credits` : null,
    prices?.screenshots ? `screenshots ${prices.screenshots}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

/**
 * What a finished read says. The transactions are said out loud either way:
 * a summary that prefilled while no rows came back used to read as success,
 * and the check after saving then asked for the same file again.
 */
function describeRead(read: StatementRead, prefilled: (string | false | undefined)[]): string {
  const filled =
    prefilled.length > 0
      ? `Filled in the ${prefilled.join(', ')} from your statement. Check them before saving.`
      : 'Enter the total from your statement.';
  const dateNote =
    read.lines.length > 0 && !read.summary.statement_date
      ? ' Finnri could not confirm the statement date, so set it from your statement.'
      : '';
  const rows =
    read.lines.length > 0
      ? `Found ${read.lines.length} transaction${read.lines.length === 1 ? '' : 's'}; after saving, Finnri adds only the ones you haven't logged.`
      : 'No transactions could be read from this file. Screenshots of the transaction pages may work.';
  const credits = read.credits_charged ? ` Used ${read.credits_charged} AI credits.` : '';
  return `${filled}${dateNote} ${rows}${credits}`;
}

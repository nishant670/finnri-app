import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { StyleSheet, View } from 'react-native';

import { DateRow } from '@/components/money/subscriptions/DateRow';
import { InputRow, RowsCard } from '@/components/money/subscriptions/FormRows';
import { ThemedText } from '@/components/themed-text';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { defaultExpectedReturn, estimateLine } from '@/lib/investment-estimate';
import {
  apiDateToLocalDate,
  dateToApiDate,
  parseAmount,
  sanitizeAmount,
  todayISO,
  type RecurringExtraFigures,
} from '@/lib/subscription-form';

type FiguresProps = {
  figures: RecurringExtraFigures;
  setFigures: Dispatch<SetStateAction<RecurringExtraFigures>>;
};

const useDateField = (setFigures: FiguresProps['setFigures']) => {
  const { pickDate } = useDatePicker();
  return async (key: 'investedBeforeOn' | 'investUntil' | 'outstandingOn', title: string, current: string) => {
    const selected = await pickDate({ title, value: apiDateToLocalDate(current || todayISO()) });
    if (selected) setFigures((figures) => ({ ...figures, [key]: dateToApiDate(selected) }));
  };
};

/**
 * Investments (audit I1, I2): what was already in before Finnri, the return
 * the user expects (pre-filled by type, theirs to change), and until when.
 * With all three the section ends on one estimate line, labelled as one.
 * Hidden against an API that does not keep these figures.
 */
export function InvestmentFigureFields({
  figures,
  setFigures,
  investmentType,
  monthly,
  stepUpPct,
  investedSoFar,
}: FiguresProps & {
  investmentType: string;
  monthly: string;
  stepUpPct: string;
  /**
   * When editing: what the API counts as put in so far (already in plus
   * every confirmed payment), so the estimate starts from it.
   */
  investedSoFar?: number;
}) {
  const pick = useDateField(setFigures);
  // Pre-fill the return for the type until the user types their own.
  useEffect(() => {
    setFigures((current) => {
      if (current.returnTouched || !current.supported) return current;
      const suggested = defaultExpectedReturn(investmentType);
      const expectedReturn = suggested === null ? '' : String(suggested);
      return current.expectedReturn === expectedReturn ? current : { ...current, expectedReturn };
    });
  }, [figures.supported, investmentType, setFigures]);

  if (!figures.supported) return null;
  const line = estimateLine({
    today: todayISO(),
    soFar: investedSoFar ?? (figures.investedBefore.trim() ? parseAmount(figures.investedBefore) : 0),
    monthly: monthly.trim() ? parseAmount(monthly) : 0,
    annualReturnPct: figures.expectedReturn.trim() ? Number(figures.expectedReturn) : null,
    until: figures.investUntil,
    stepUpPct: stepUpPct.trim() ? Number(stepUpPct) : 0,
  });
  return (
    <View testID="recurring-investment-figures" style={styles.block}>
      <RowsCard>
        <InputRow
          label="Already in"
          accessibilityLabel="Already invested before Finnri"
          value={figures.investedBefore}
          onChangeText={(value) => setFigures((current) => ({ ...current, investedBefore: sanitizeAmount(value) }))}
          keyboardType="decimal-pad"
          prefix="₹"
          placeholder="0"
        />
        {figures.investedBefore.trim() ? (
          <DateRow
            label="As of"
            accessibilityLabel="Already invested as of"
            value={figures.investedBeforeOn}
            placeholder="Today"
            onPress={() => void pick('investedBeforeOn', 'Already in, as of', figures.investedBeforeOn)}
            divider
          />
        ) : null}
        <InputRow
          label="Return"
          accessibilityLabel="Expected return a year"
          testID="recurring-expected-return"
          value={figures.expectedReturn}
          onChangeText={(value) =>
            setFigures((current) => ({ ...current, returnTouched: true, expectedReturn: sanitizeAmount(value) }))
          }
          keyboardType="decimal-pad"
          suffix="% a year (your guess)"
          placeholder="Not set"
          divider
        />
        <DateRow
          label="Until"
          accessibilityLabel="Paying in until"
          value={figures.investUntil}
          placeholder="No end"
          onPress={() => void pick('investUntil', 'Paying in until', figures.investUntil)}
          divider
        />
      </RowsCard>
      <ThemedText tone="muted" style={styles.note} testID="recurring-investment-estimate">
        {line ??
          '"Already in" counts what you put in before Finnri. After that, only payments you confirm are counted.'}
      </ThemedText>
    </View>
  );
}

/**
 * Loans (audit N1): start from what the lender's app shows today. Finnri
 * takes the EMIs confirmed after that day off it.
 */
export function LoanFigureFields({ figures, setFigures }: FiguresProps) {
  const pick = useDateField(setFigures);
  if (!figures.supported) return null;
  return (
    <View testID="recurring-loan-figures" style={styles.block}>
      <RowsCard>
        <InputRow
          label="Left to repay"
          accessibilityLabel="Left to repay, from your lender's app"
          testID="recurring-loan-outstanding"
          value={figures.outstanding}
          onChangeText={(value) => setFigures((current) => ({ ...current, outstanding: sanitizeAmount(value) }))}
          keyboardType="decimal-pad"
          prefix="₹"
          placeholder="From your lender's app"
        />
        {figures.outstanding.trim() ? (
          <DateRow
            label="As on"
            accessibilityLabel="Left to repay as on"
            value={figures.outstandingOn}
            placeholder="Today"
            onPress={() => void pick('outstandingOn', 'Left to repay, as on', figures.outstandingOn)}
            divider
          />
        ) : null}
      </RowsCard>
      <ThemedText tone="muted" style={styles.note}>
        The figure your lender shows is the surest start. EMIs you confirm after that day come off it.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 12 },
  note: { fontSize: 12, lineHeight: 17, marginTop: 6, paddingHorizontal: 4 },
});

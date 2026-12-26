import { useRouter } from 'expo-router';

import {
  amountWorthChecking,
  findingsLine,
  monthName,
  type MoneyCheck,
} from '@/lib/money-check';
import { formatMoney } from '@/lib/money';
import { NavCard } from './insight-ui';
import { Reflow } from './Reflow';

/** The money check's hue: the same amber as a "watch" budget, never red. */
const CHECK_HUE = '#D97706';

/**
 * The money check's door on Insights (B4, decision 1) while the period is
 * empty: "November money check · 3 things to look at". On the 1st of a month
 * there is no "What stands out" to be a row of, and last month's check is the
 * most useful thing on the tab. Otherwise it is a row there (`lib/stands-out`).
 */
export function MoneyCheckCard({ check }: { check: MoneyCheck }) {
  const router = useRouter();
  const count = check.findings.length;
  const atStake = amountWorthChecking(check.findings);
  const body =
    count === 0
      ? 'Checked for double entries, fees, price rises, missed bills, refunds and money owed.'
      : atStake > 0
        ? `${formatMoney(atStake)} worth checking. Based on what you logged.`
        : 'Ways to put more toward your goal. Based on what you logged.';

  return (
    <Reflow>
      <NavCard
        icon={count === 0 ? 'check-decagram-outline' : 'magnify-scan'}
        hue={CHECK_HUE}
        eyebrow={`${monthName(check.month)} money check`}
        title={findingsLine(check)}
        body={body}
        accessibilityLabel={`${monthName(check.month)} money check. ${findingsLine(check)}. Open it.`}
        onPress={() => router.push({ pathname: '/money-check', params: { month: check.month } })}
      />
    </Reflow>
  );
}

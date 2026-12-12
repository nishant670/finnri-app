import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuthStore } from '@/hooks/use-auth-store';
import {
  amountWorthChecking,
  fetchMoneyCheck,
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
 * The money check's door on Insights (B4, decision 1): "November money check ·
 * 3 things to look at", or "Nothing looks off". Always last month, whatever
 * period Insights shows, so it loads on its own. Hidden until it has an
 * answer and when the check cannot run (offline): a card that only says
 * "couldn't load" is not worth the space at the top of the tab.
 */
export function MoneyCheckCard() {
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const [check, setCheck] = useState<MoneyCheck | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      let live = true;
      fetchMoneyCheck(token)
        .then((next) => {
          if (live) setCheck(next);
        })
        .catch(() => {
          if (live) setCheck(null);
        });
      return () => {
        live = false;
      };
    }, [token])
  );

  if (!check) return null;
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

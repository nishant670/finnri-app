import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SubscriptionsPanel } from '@/components/money/SubscriptionsPanel';
import { markAffordEmiAdded, useAffordStore } from '@/hooks/use-afford-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { track } from '@/lib/analytics';

/**
 * The standalone route, kept because the recurring review deep-links here with
 * a candidate to convert (`?source=recurring_review&merchant=…`). The Money
 * tab renders the same panel embedded.
 */
export default function SubscriptionsScreen() {
  const colors = useThemeTokens().colors;
  const router = useRouter();
  const params = useLocalSearchParams<{ source?: string }>();
  // Read once: the panel clears its params after using them.
  const fromAfford = useRef(params.source === 'afford').current;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }}>
      <SubscriptionsPanel
        // "Add the EMI" on a purchase plan (B6): the form is the whole visit.
        // Saved or closed, it goes back to the plan, which marks it added.
        onFormDone={
          fromAfford
            ? (saved) => {
                if (saved) {
                  markAffordEmiAdded();
                  const mode = useAffordStore.getState().pay?.mode;
                  if (mode) track('afford_committed', mode);
                }
                router.back();
              }
            : undefined
        }
      />
    </SafeAreaView>
  );
}

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EMIAdjustCard } from '@/components/emi/EMIAdjustCard';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { ListRow } from '@/components/ui/ListRow';
import { StateView } from '@/components/ui/StateView';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchEMIAdjustments, type EMIAdjustment, type EMIAdjustmentEMI } from '@/lib/emi-adjustments';
import { firstName } from '@/lib/emi-payer';
import { formatMoney } from '@/lib/money';

/**
 * Where the notifications about adjusting EMIs open: the question or how it
 * stands, and every EMI it covers, each opening its own screen.
 */
export default function EMIAdjustmentScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const agreementId = Number(id);
  const theme = useThemeTokens().colors;
  const bottom = useBottomInset(32);
  const { token } = useAuthStore();
  const [list, setList] = useState<EMIAdjustment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Who it was with, so the card stays when "Stop" or "Not now" ends it.
  const [friendId, setFriendId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      const next = await fetchEMIAdjustments(token);
      setList(next);
      const found = next.find((item) => item.id === agreementId);
      if (found) setFriendId(found.friend_id);
    } catch (loadError) {
      setError(getFriendlyErrorMessage(loadError, 'Unable to load this right now.'));
    }
  }, [agreementId, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/split');
  };

  const adjustment = list?.find((item) => item.id === agreementId || item.friend_id === friendId);

  const section = (heading: string, emis: EMIAdjustmentEMI[]) =>
    emis.length === 0 ? null : (
      <View>
        <ThemedText style={[styles.heading, { color: theme.text }]}>{heading}</ThemedText>
        <View style={[styles.list, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {emis.map((emi, index) => (
            <ListRow
              key={emi.request_id}
              icon="credit-card-clock-outline"
              hue={theme.accent}
              title={emi.title}
              meta={`${emi.months_left} ${emi.months_left === 1 ? 'month' : 'months'} left`}
              amount={`${formatMoney(emi.monthly_amount)}/mo`}
              divider={index > 0}
              chevron
              accessibilityLabel={`${emi.title}, ${formatMoney(emi.monthly_amount)} a month`}
              onPress={() =>
                emi.plan_id
                  ? router.push({ pathname: '/emi-plans/[id]', params: { id: String(emi.plan_id) } })
                  : router.push({
                      pathname: '/split/emi-requests/[id]',
                      params: { id: String(emi.request_id) },
                    })
              }
            />
          ))}
        </View>
      </View>
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Adjust EMIs" onBack={goBack} />
      {adjustment ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: bottom }}>
          <EMIAdjustCard adjustment={adjustment} onAnswered={setList} />
          {section(`${firstName(adjustment.friend_name)} pays you`, adjustment.they_pay)}
          {section(`You pay ${firstName(adjustment.friend_name)}`, adjustment.you_pay)}
        </ScrollView>
      ) : list || error ? (
        <View style={styles.center}>
          <StateView
            icon="swap-horizontal"
            title={error ? 'This did not load' : 'Nothing to adjust now'}
            message={
              error ?? 'Each EMI is paid in full. Open a friend in Splits to see the EMIs between you.'
            }
            actionLabel={error ? 'Try again' : 'Open Splits'}
            onAction={() => (error ? void load() : router.replace('/(tabs)/split'))}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  heading: { marginTop: 28, marginBottom: 10, fontFamily: Fonts.title, fontSize: 16, lineHeight: 22 },
  list: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
});

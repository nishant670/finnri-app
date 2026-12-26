import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney } from '@/lib/money';
import { firstName } from '@/lib/emi-payer';
import { EMIPlan, formatEMIProgress, isNoCostEMI } from '@/lib/emi-plans';
import { calendarDay } from '@/lib/statement-dates';

const TText = cssInterop(ThemedText, { className: 'style' });

const formatDay = (value?: string) => {
  if (!value) return '';
  const parsed = new Date(`${calendarDay(value)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * The EMI plans holding part of this card's limit.
 *
 * The number this section exists to explain is the purple arc on the limit
 * ring. A user who cannot spend up to their limit is owed a straight answer
 * about what is in the way, and "₹55,000 is held for 11 remaining instalments"
 * is that answer. It sits behind the card page's "EMIs" line, which only shows
 * while there is an active plan.
 */
export function EMIPlansSection({
  plans,
  blockedPrincipal,
  onAdd,
  onOpenPlan,
}: {
  plans: EMIPlan[];
  blockedPrincipal: number;
  onAdd: () => void;
  onOpenPlan: (plan: EMIPlan) => void;
}) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;

  const active = plans.filter((plan) => plan.status === 'active');

  return (
    <View>
      {blockedPrincipal > 0 && (
        <View className="flex-row items-center gap-2">
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#8B5CF6' }} />
          <TText className="flex-1 text-xs" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            {formatMoney(blockedPrincipal)} of your limit is held for instalments still to be billed
          </TText>
        </View>
      )}
      <View className="mt-3 gap-2">
        {active.map((plan) => (
          <EMIPlanRow key={plan.id} plan={plan} onPress={() => onOpenPlan(plan)} />
        ))}
      </View>
      <Button
        label="Add an EMI"
        icon="plus"
        variant="outline"
        height={44}
        accessibilityLabel="Add EMI plan"
        onPress={onAdd}
        style={{ marginTop: 12 }}
      />
    </View>
  );
}

function EMIPlanRow({ plan, onPress }: { plan: EMIPlan; onPress: () => void }) {
  const theme = useThemeTokens().colors;
  const { progress } = plan;

  const paidFraction =
    progress.installments_total > 0
      ? progress.installments_paid / progress.installments_total
      : 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`EMI plan for ${plan.title}`}
      onPress={onPress}
      className="rounded-2xl border px-4 py-4"
      style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <TText
            className="text-base"
            numberOfLines={1}
            style={{ fontFamily: Fonts.title, color: theme.text }}>
            {plan.title}
          </TText>
          <TText
            className="mt-1 text-xs"
            numberOfLines={1}
            style={{ fontFamily: Fonts.body, color: theme.muted }}>
            {formatMoney(plan.monthly_amount)}/mo · {formatEMIProgress(progress)}
            {isNoCostEMI(plan) ? ' · No cost' : ` · ${plan.annual_rate_pct}%`}
            {/* Friend's EMI: whose money this plan really is. */}
            {plan.payer && plan.payer.status !== 'ended'
              ? ` · ${firstName(plan.payer.friend_name)} pays`
              : ''}
          </TText>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={20} color={theme.muted} />
      </View>

      <View
        className="mt-3 h-1.5 overflow-hidden rounded-full"
        style={{ backgroundColor: theme.secondary }}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(paidFraction * 100) }}>
        <View
          className="h-full rounded-full"
          style={{
            width: `${Math.max(3, paidFraction * 100)}%`,
            backgroundColor: '#8B5CF6',
          }}
        />
      </View>

      <View className="mt-3 flex-row items-center justify-between">
        <TText className="text-[11px]" style={{ fontFamily: Fonts.body, color: theme.muted }}>
          {formatMoney(progress.principal_remaining)} left of {formatMoney(plan.principal)}
        </TText>
        {progress.next_due_date && (
          <TText className="text-[11px]" style={{ fontFamily: Fonts.body, color: theme.muted }}>
            Next {formatDay(progress.next_due_date)}
          </TText>
        )}
      </View>
    </Pressable>
  );
}

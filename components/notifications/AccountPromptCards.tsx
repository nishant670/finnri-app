import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AccountLinkPrompt } from '@/components/accounts/AccountLinkPrompt';
import type { AccountPrompts } from '@/components/notifications/useAccountPrompts';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * "Add due dates to 2 credit cards" and "Does this debit card pay from HDFC?"
 * under Needs you, one of each at a time. The due-date card goes once every
 * card has one; the link question also goes on "Not now".
 */
export function AccountPromptCards({ prompts }: { prompts: AccountPrompts }) {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const { cardsMissingDueDate, linkSuggestion } = prompts;
  return (
    <>
      {cardsMissingDueDate > 0 ? (
        <PressableView
          testID="needs-you-due-dates"
          accessibilityRole="button"
          onPress={() =>
            router.push({
              pathname: '/(tabs)/money',
              params: { segment: 'accounts', filter: 'credit_cards' },
            })
          }
          style={[
            styles.block,
            styles.notice,
            { backgroundColor: colors.warningSurface, borderColor: colors.warningBorder },
          ]}
          pressedStyle={styles.pressed}>
          <MaterialCommunityIcons name="calendar-alert-outline" size={20} color={colors.warning} />
          <ThemedText style={[styles.noticeText, { color: colors.text }]}>
            Add due dates to {cardsMissingDueDate} credit card{cardsMissingDueDate > 1 ? 's' : ''} for better
            reminders.
          </ThemedText>
          <MaterialCommunityIcons name="chevron-right" size={18} color={colors.text} />
        </PressableView>
      ) : null}
      {linkSuggestion ? (
        <View style={styles.block}>
          <AccountLinkPrompt
            suggestion={linkSuggestion}
            busy={prompts.isLinking}
            error={prompts.linkError}
            onLink={() => void prompts.acceptLink()}
            onChoose={() =>
              router.push({ pathname: '/accounts/manage', params: { id: String(linkSuggestion.way.id) } })
            }
            onDismiss={prompts.declineLink}
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // The margins every card under Needs you has.
  block: {
    marginHorizontal: SCREEN_GUTTER,
    marginBottom: 12,
  },
  notice: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 14,
    paddingRight: 10,
    borderWidth: 1,
    borderRadius: 14,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.7,
  },
});

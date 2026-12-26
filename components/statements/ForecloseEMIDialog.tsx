import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PressableView } from '@/components/ui/PressableView';
import { ThemedConfirmDialog } from '@/components/ui/ThemedConfirmDialog';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { forecloseFriendChoices, forecloseFriendDefault, type EMIPlanPayer } from '@/lib/emi-payer';
import type { FriendDuesChoice } from '@/lib/emi-plans';
import { haptics } from '@/lib/haptics';

/**
 * "Foreclose this plan?", and, when a friend still has months to pay back,
 * what happens to those (docs/friend-emi/PLAN_2026-12-02.md, D6). Asked every
 * time, starting on the choice that changes nothing for the friend.
 */
export function ForecloseEMIDialog({
  visible,
  payer,
  loading,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  payer: EMIPlanPayer | null;
  loading: boolean;
  onCancel: () => void;
  /** Without a choice when no friend has months to come. */
  onConfirm: (friendDues?: FriendDuesChoice) => void;
}) {
  const { colors } = useThemeTokens();
  const [choice, setChoice] = useState<FriendDuesChoice>('keep');
  useEffect(() => {
    if (visible) setChoice('keep');
  }, [visible]);

  const friend = payer ? forecloseFriendChoices(payer) : null;

  return (
    <ThemedConfirmDialog
      visible={visible}
      title="Foreclose this plan?"
      destructive
      iconName="calendar-remove-outline"
      message={
        'Every instalment still to come is cancelled, and the credit limit it was holding comes back at once. Instalments already on a bill stay.' +
        (friend ? ` ${friend.question}` : '')
      }
      confirmLabel="Foreclose"
      loading={loading}
      onCancel={onCancel}
      onConfirm={() => onConfirm(friend ? choice : payer ? forecloseFriendDefault(payer) : undefined)}>
      {friend ? (
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {friend.choices.map((option) => {
            const selected = option.value === choice;
            return (
              <PressableView
                key={option.value}
                testID={`foreclose-friend-${option.value}`}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: loading }}
                accessibilityLabel={`${option.title}. ${option.detail}`}
                disabled={loading}
                onPress={() => {
                  haptics.select();
                  setChoice(option.value);
                }}
                pressedStyle={styles.pressed}
                style={[
                  styles.choice,
                  { borderColor: selected ? colors.selectedBorder : colors.border },
                  selected && { backgroundColor: colors.selectedFill },
                ]}>
                <ThemedText style={[styles.title, { color: colors.text }]}>{option.title}</ThemedText>
                <ThemedText tone="muted" style={styles.detail}>
                  {option.detail}
                </ThemedText>
              </PressableView>
            );
          })}
        </View>
      ) : null}
    </ThemedConfirmDialog>
  );
}

const styles = StyleSheet.create({
  choices: {
    alignSelf: 'stretch',
    gap: 8,
    marginTop: 16,
  },
  choice: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  title: {
    fontFamily: Fonts.title,
    fontSize: 14,
    lineHeight: 20,
  },
  detail: {
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.72,
  },
});

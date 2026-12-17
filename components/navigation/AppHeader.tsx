import { MaterialCommunityIcons } from '@expo/vector-icons';
import type React from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type AppHeaderProps = {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightIcon?: keyof typeof MaterialCommunityIcons.glyphMap;
  onRightPress?: () => void;
  /** What TalkBack says for the right icon; defaults to what the icon means. */
  rightAccessibilityLabel?: string;
  /** What TalkBack says for the back button. */
  backAccessibilityLabel?: string;
  rightNode?: React.ReactNode;
  /** Drawn between the back button and the title — a group's tile, say. */
  leading?: React.ReactNode;
  /** Makes the title block a button, for a title that opens something. */
  onTitlePress?: () => void;
  titleAccessibilityLabel?: string;
  style?: ViewStyle;
};

/** What the header's stock right icons do, for TalkBack. */
const RIGHT_ICON_LABELS: Partial<Record<keyof typeof MaterialCommunityIcons.glyphMap, string>> = {
  plus: 'Add',
  'dots-horizontal': 'More options',
  'dots-vertical': 'More options',
  'help-circle-outline': 'Help',
};

/** The icon's meaning, or its name read as words when it has no entry. */
export const iconLabel = (icon: keyof typeof MaterialCommunityIcons.glyphMap) =>
  RIGHT_ICON_LABELS[icon] ?? icon.replace(/-outline$/, '').replace(/-/g, ' ');

export function AppHeader({
  title,
  subtitle,
  onBack,
  rightIcon,
  onRightPress,
  rightAccessibilityLabel,
  backAccessibilityLabel = 'Go back',
  rightNode,
  leading,
  onTitlePress,
  titleAccessibilityLabel,
  style,
}: AppHeaderProps) {
  const theme = useThemeTokens();
  const colors = theme.colors;

  return (
    <View
      /*
       * The padding is a style rather than `px-6 py-4`, so that a caller can
       * turn it off. Tailwind's `px-*` compiles to `paddingLeft`/`paddingRight`,
       * and Yoga reads a longhand as more specific than the `paddingHorizontal`
       * an override would naturally reach for — so the override lost and the
       * Split header sat at 48pt while every other screen sat at 24. Same
       * shorthand on both sides means the last one written wins, which is what
       * an override is for.
       */
      className="flex-row items-center"
      style={[
        { backgroundColor: colors.background, paddingHorizontal: 24, paddingVertical: 16 },
        style,
      ]}>
      {onBack && (
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={backAccessibilityLabel}
          className="mr-4 h-10 w-10 items-center justify-center rounded-full"
          style={{ backgroundColor: colors.card }}
          hitSlop={12}>
          <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
        </Pressable>
      )}

      {leading ? <View className="mr-3">{leading}</View> : null}

      <Pressable
        className="min-w-0 flex-1"
        disabled={!onTitlePress}
        onPress={onTitlePress}
        accessibilityRole={onTitlePress ? 'button' : undefined}
        accessibilityLabel={onTitlePress ? titleAccessibilityLabel : undefined}>
        <ThemedText
          numberOfLines={1}
          className="text-xl font-black"
          style={{ color: colors.text, fontFamily: Fonts.title }}>
          {title}
        </ThemedText>
        {subtitle && (
          <ThemedText numberOfLines={1} className="mt-0.5 text-xs" style={{ color: `${colors.text}99` }}>
            {subtitle}
          </ThemedText>
        )}
      </Pressable>

      {rightNode ??
        (rightIcon ? (
          <Pressable
            onPress={onRightPress}
            accessibilityRole="button"
            accessibilityLabel={rightAccessibilityLabel ?? iconLabel(rightIcon)}
            className="ml-4 h-10 w-10 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.card }}
            hitSlop={12}>
            <MaterialCommunityIcons name={rightIcon} size={22} color={colors.accent} />
          </Pressable>
        ) : (
          <View className="ml-4 h-10 w-10" />
        ))}
    </View>
  );
}

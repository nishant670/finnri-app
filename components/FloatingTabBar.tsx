import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { CommonActions } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { Motion } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { haptics } from '@/lib/haptics';

/**
 * The floating bottom bar (visual refresh, boards R25-TabBar and
 * R25-TabBar-Motion).
 *
 * One grid for everything: the bar sits 16 in from each side and 12 above the
 * bottom, is 64 tall, and inside an 8 inset holds six equal slots. A closed
 * tab takes one slot and shows its icon; the open tab takes two and shows its
 * icon and its name inside a pill. So the pill is the same size on every tab
 * and sits 8 from every edge of the bar.
 */
export const TAB_BAR = {
  side: 16,
  bottom: 12,
  height: 64,
  inset: 8,
  pillHeight: 48,
  icon: 22,
  gap: 8,
  /** The page fades into the ground over this much, from the bottom up. */
  fade: 104,
} as const;

/** The five tabs, in the bar's order, with the drawn icon each one wears. */
const TAB_ICONS: Record<string, LineIconName> = {
  insight: 'trend',
  money: 'wallet',
  index: 'home',
  split: 'users',
  profile: 'user',
};

/** The old name is gone by a quarter of the move; the new one starts half-way. */
const NAME_OUT = 0.25;
const NAME_IN = 0.5;

/** One slot: the bar's inside width in `tabs + 1` parts, since the open tab takes two. */
export function slotWidth(barWidth: number, tabs: number): number {
  return (barWidth - TAB_BAR.inset * 2) / (tabs + 1);
}

/**
 * Where tab `index` starts, measured from the bar's inset, while the pill is
 * at `position`. `position` is a tab's index at rest and a fraction in
 * between during a move, which is how a tab the pill passes slides one slot
 * over on the same glide.
 */
export function slotLeft(index: number, position: number, unit: number): number {
  'worklet';
  return unit * (index + Math.min(1, Math.max(0, index - position)));
}

/** How open tab `index` is with the pill at `position`: 1 under the pill, 0 a slot or more away. */
export function openness(index: number, position: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(index - position));
}

/**
 * The room a tab's own scroll content must leave under its last row, so the
 * row can be scrolled clear of the floating bar: the bar, its 12 on each
 * side, and the phone's own navigation inset.
 */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return TAB_BAR.height + TAB_BAR.bottom * 2 + insets.bottom;
}

type TabVisualProps = {
  index: number;
  label: string;
  icon: LineIconName;
  unit: number;
  position: SharedValue<number>;
  nameOpacity: SharedValue<number>;
};

/** One tab's icon and name. It never takes a touch: the targets sit above it. */
function TabVisual({ index, label, icon, unit, position, nameOpacity }: TabVisualProps) {
  const { colors } = useThemeTokens();
  // Until the name has been measured, a width that centres a typical name.
  const [nameWidth, setNameWidth] = useState(40);
  const maxNameWidth = Math.max(0, unit * 2 - TAB_BAR.icon - TAB_BAR.gap - 24);

  const groupStyle = useAnimatedStyle(() => {
    const left = slotLeft(index, position.value, unit);
    const open = openness(index, position.value);
    const closedX = left + (unit - TAB_BAR.icon) / 2;
    const openX = left + (unit * 2 - (TAB_BAR.icon + TAB_BAR.gap + nameWidth)) / 2;
    return { transform: [{ translateX: closedX + (openX - closedX) * open }] };
  });
  const accentIconStyle = useAnimatedStyle(() => ({ opacity: openness(index, position.value) }));
  const mutedIconStyle = useAnimatedStyle(() => ({ opacity: 1 - openness(index, position.value) }));
  const nameStyle = useAnimatedStyle(() => ({ opacity: nameOpacity.value }));

  return (
    <Animated.View pointerEvents="none" style={[styles.group, groupStyle]}>
      <View style={styles.icon}>
        <Animated.View style={[StyleSheet.absoluteFill, mutedIconStyle]}>
          <LineIcon name={icon} size={TAB_BAR.icon} color={colors.muted} strokeWidth={1.9} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, accentIconStyle]}>
          <LineIcon name={icon} size={TAB_BAR.icon} color={colors.accentInk} strokeWidth={2.1} />
        </Animated.View>
      </View>
      <Animated.View style={nameStyle}>
        <ThemedText
          numberOfLines={1}
          // A larger text setting may widen the name a little, never past the pill.
          maxFontSizeMultiplier={1.15}
          onLayout={(event) => setNameWidth(Math.min(event.nativeEvent.layout.width, maxNameWidth))}
          style={[styles.name, { maxWidth: maxNameWidth }]}>
          {label}
        </ThemedText>
      </Animated.View>
    </Animated.View>
  );
}

/** The page fading into the ground behind the bar, so a row never ends on a hard edge. */
function BarFade({ width, height, color }: { width: number; height: number; color: string }) {
  const solid = height - TAB_BAR.fade;
  return (
    <Svg pointerEvents="none" width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="tab-bar-fade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0} />
          <Stop offset="0.34" stopColor={color} stopOpacity={0.94} />
          <Stop offset="1" stopColor={color} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={TAB_BAR.fade} fill="url(#tab-bar-fade)" />
      {solid > 0 ? <Rect x={0} y={TAB_BAR.fade} width={width} height={solid} fill={color} /> : null}
    </Svg>
  );
}

export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors, shadows, mode } = useThemeTokens();
  const motion = useMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const tabs = state.routes.filter((route) => route.name in TAB_ICONS);
  const focusedKey = state.routes[state.index]?.key;
  const focused = tabs.findIndex((route) => route.key === focusedKey);
  // A screen that lives in the navigator without a tab of its own (App mood)
  // leaves the pill where it was; the bar is not drawn there.
  const target = focused < 0 ? 0 : focused;

  const barWidth = width - TAB_BAR.side * 2;
  const unit = slotWidth(barWidth, tabs.length);

  const position = useSharedValue(target);
  // One opacity per name. A fixed five, as hooks must be: the bar has five tabs.
  const names = [
    useSharedValue(target === 0 ? 1 : 0),
    useSharedValue(target === 1 ? 1 : 0),
    useSharedValue(target === 2 ? 1 : 0),
    useSharedValue(target === 3 ? 1 : 0),
    useSharedValue(target === 4 ? 1 : 0),
  ];

  const duration = motion.duration('sheet');
  useEffect(() => {
    if (focused < 0) return;
    // Retargets from wherever the pill is, so a second tap mid-move turns it
    // round without a jump. With reduce-motion the duration is 0: a cut.
    position.value = withTiming(focused, { duration, easing: Easing.bezier(...Motion.ease.glide) });
    names.forEach((name, index) => {
      name.value =
        index === focused
          ? withDelay(duration * NAME_IN, withTiming(1, { duration: duration * (1 - NAME_IN) }))
          : withTiming(0, { duration: duration * NAME_OUT });
    });
    // `names` is five stable shared values, and `position` one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, duration]);

  const pillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: position.value * unit }] }));

  if (focused < 0) return null;

  const height = TAB_BAR.fade + insets.bottom;

  return (
    <View pointerEvents="box-none" style={[styles.root, { height }]}>
      <BarFade width={width} height={height} color={colors.background} />
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          {
            left: TAB_BAR.side,
            width: barWidth,
            bottom: TAB_BAR.bottom + insets.bottom,
            backgroundColor: colors.card,
            borderColor: colors.edge,
          },
          shadows.bar,
        ]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            { width: unit * 2, backgroundColor: mode === 'light' ? colors.soft : colors.halo },
            pillStyle,
          ]}
        />
        {tabs.map((route, index) => {
          const options = descriptors[route.key].options;
          return (
            <TabVisual
              key={route.key}
              index={index}
              label={options.title ?? route.name}
              icon={TAB_ICONS[route.name]}
              unit={unit}
              position={position}
              nameOpacity={names[index]}
            />
          );
        })}
        {tabs.map((route, index) => {
          const options = descriptors[route.key].options;
          const selected = index === focused;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!selected && !event.defaultPrevented) {
              navigation.dispatch({ ...CommonActions.navigate(route), target: state.key });
            }
          };
          return (
            <Pressable
              key={route.key}
              testID={options.tabBarButtonTestID}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? options.title ?? route.name}
              onPressIn={() => haptics.select()}
              onPress={onPress}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              style={[
                styles.target,
                { left: TAB_BAR.inset - 1 + slotLeft(index, focused, unit), width: selected ? unit * 2 : unit },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  bar: {
    position: 'absolute',
    height: TAB_BAR.height,
    borderRadius: TAB_BAR.height / 2,
    borderWidth: 1,
  },
  pill: {
    position: 'absolute',
    // One less than the inset on each axis: the bar's hairline takes the other.
    left: TAB_BAR.inset - 1,
    top: TAB_BAR.inset - 1,
    height: TAB_BAR.pillHeight,
    borderRadius: TAB_BAR.pillHeight / 2,
  },
  group: {
    position: 'absolute',
    left: TAB_BAR.inset - 1,
    top: TAB_BAR.inset - 1,
    height: TAB_BAR.pillHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: TAB_BAR.gap,
  },
  icon: {
    width: TAB_BAR.icon,
    height: TAB_BAR.icon,
  },
  name: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  target: {
    position: 'absolute',
    top: TAB_BAR.inset - 1,
    height: TAB_BAR.pillHeight,
  },
});

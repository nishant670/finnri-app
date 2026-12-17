import { cssInterop } from 'nativewind';
import { useState } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type Insets,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

/** The smallest side a finger should have to hit, in dp (Android's guidance). */
export const MIN_TOUCH_TARGET = 48;

type MeasuredSlop = { horizontal: number; vertical: number };
const NO_SLOP: MeasuredSlop = { horizontal: 0, vertical: 0 };

/** How far past each edge a touch may land so a side of `size` dp reaches the minimum. */
const slopFor = (size: number) =>
  size >= MIN_TOUCH_TARGET ? 0 : Math.ceil((MIN_TOUCH_TARGET - size) / 2);

/**
 * The slop a laid-out pressable needs. A collapsed one (a row folded to
 * nothing mid-animation) gets none, so it never leaves an unseen target behind.
 */
function measureSlop(width: number, height: number): MeasuredSlop {
  if (width < 1 || height < 1) return NO_SLOP;
  return { horizontal: slopFor(width), vertical: slopFor(height) };
}

/** The caller's own `hitSlop` and the measured one, whichever reaches further on each side. */
export function mergeHitSlop(own: PressableProps['hitSlop'], measured: MeasuredSlop): PressableProps['hitSlop'] {
  if (measured.horizontal === 0 && measured.vertical === 0) return own;
  const side = (key: keyof Insets) => (typeof own === 'number' ? own : (own?.[key] ?? 0));
  return {
    top: Math.max(side('top'), measured.vertical),
    bottom: Math.max(side('bottom'), measured.vertical),
    left: Math.max(side('left'), measured.horizontal),
    right: Math.max(side('right'), measured.horizontal),
  };
}

export type PressableViewProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** Laid over `style` while a finger is down — an opacity, a scale. */
  pressedStyle?: StyleProp<ViewStyle>;
  className?: string;
};

/**
 * A Pressable whose style is always plain styles, with the pressed look as a
 * second, static style.
 *
 * NativeWind wraps every Pressable and reads its `style` as styles to merge.
 * `style={({ pressed }) => …}` is a function, not a style, so on a device it
 * was dropped — and every rule inside it went with it. The bill-scan sheet
 * lost its rows: icon and chevron stacked, the labels collapsed to nothing,
 * and Cancel slid to the left. Lint now refuses a style callback; this is
 * what to reach for instead.
 *
 * It also keeps itself reachable (audit A11Y-2). 32 dp chips and 36 dp icon
 * buttons are drawn all over the app, and a finger needs about 48. Once laid
 * out, anything smaller takes a `hitSlop` that makes up the difference, so
 * the touch area grows and the drawing does not move. A caller's own
 * `hitSlop` is kept wherever it reaches further.
 */
export function PressableView({
  style,
  pressedStyle,
  onPressIn,
  onPressOut,
  onLayout,
  hitSlop,
  ...rest
}: PressableViewProps) {
  const [pressed, setPressed] = useState(false);
  const [slop, setSlop] = useState<MeasuredSlop>(NO_SLOP);
  return (
    <Pressable
      {...rest}
      hitSlop={mergeHitSlop(hitSlop, slop)}
      onLayout={(event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        const next = measureSlop(width, height);
        // Same numbers, same object: a pressable that is big enough never re-renders for this.
        setSlop((current) =>
          current.horizontal === next.horizontal && current.vertical === next.vertical ? current : next
        );
        onLayout?.(event);
      }}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={pressed && pressedStyle ? [style, pressedStyle] : style}
    />
  );
}

cssInterop(PressableView, { className: 'style' });

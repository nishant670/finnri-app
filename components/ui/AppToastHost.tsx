import { useEffect, useRef } from 'react';
import { Animated as RNAnimated } from 'react-native';

import { SaveConfirmationToast } from '@/components/home/SaveConfirmationToast';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useMotion } from '@/hooks/use-motion';
import { hideAppToast, useAppToast } from '@/lib/app-toast';

/** Long enough to read a line and reach its button. */
const DWELL_MS = 5000;

/** Draws `showAppToast` over any screen, clear of the tab bar and the system buttons. */
export function AppToastHost() {
  const toast = useAppToast((state) => state.toast);
  const motion = useMotion();
  const bottom = useBottomInset(80);
  const anim = useRef(new RNAnimated.Value(0)).current;

  useEffect(() => {
    if (!toast) return undefined;
    anim.setValue(0);
    const animation = RNAnimated.sequence([
      RNAnimated.timing(anim, { toValue: 1, duration: motion.duration('base'), useNativeDriver: true }),
      RNAnimated.delay(DWELL_MS),
      RNAnimated.timing(anim, { toValue: 0, duration: motion.exitDuration('base'), useNativeDriver: true }),
    ]);
    animation.start(({ finished }) => {
      if (finished) hideAppToast(toast.id);
    });
    return () => animation.stop();
  }, [anim, motion, toast]);

  if (!toast) return null;
  const { onAction } = toast;
  return (
    <SaveConfirmationToast
      message={toast.message}
      anim={anim}
      bottom={bottom}
      actionLabel={toast.actionLabel}
      onAction={
        onAction
          ? () => {
              hideAppToast(toast.id);
              onAction();
            }
          : undefined
      }
    />
  );
}

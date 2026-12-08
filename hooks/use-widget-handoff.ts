import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import {
  handOverCapture,
  requestTyping,
  takeCapture,
  takeTypingRequest,
  useLaunchHandoff,
} from '@/lib/launch-handoff';

/**
 * Clearing the param is tidiness, not safety: the store never hands the same
 * file over twice. So a `setParams` refused because navigation isn't ready yet
 * must not throw out of the effect that has just handed the recording over.
 */
const clearParam = (router: ReturnType<typeof useRouter>, params: Record<string, string>) => {
  try {
    router.setParams(params);
  } catch {
    // Left in the URL; harmless, see above.
  }
};

type Options = {
  /** Home's `captureFile` param: a widget or quick-settings recording. */
  captureFile?: string | string[];
  /** Home's `compose` param; `type` is the widget's keyboard button. */
  compose?: string;
  /** Called once per recording, by the Home that stays. */
  onCapture: (uri: string) => void;
  /** Called once per keyboard-button tap, by the Home that stays. */
  onTyping: () => void;
};

/**
 * Home's end of `lib/launch-handoff`. Whatever arrives in the URL is handed to
 * the store first and cleared from the params after, so a failed `setParams`
 * can't lose the recording, and the store never hands the same file over twice. It is taken
 * only while the launch is settled, which on a launch through the PIN screen
 * keeps it away from the Home under the splash that the PIN screen replaces.
 */
export function useWidgetHandoff({ captureFile, compose, onCapture, onTyping }: Options) {
  const router = useRouter();

  useEffect(() => {
    const uri = Array.isArray(captureFile) ? captureFile[0] : captureFile;
    if (!uri) return;
    handOverCapture(uri);
    clearParam(router, { captureFile: '' });
  }, [captureFile, router]);

  useEffect(() => {
    if (compose !== 'type') return;
    requestTyping();
    clearParam(router, { compose: '' });
  }, [compose, router]);

  const settled = useLaunchHandoff((state) => state.settled);
  const pendingCaptureUri = useLaunchHandoff((state) => state.captureUri);
  const typingRequested = useLaunchHandoff((state) => state.typingRequested);

  useEffect(() => {
    if (!settled || !pendingCaptureUri) return;
    const uri = takeCapture();
    if (uri) onCapture(uri);
  }, [onCapture, pendingCaptureUri, settled]);

  useEffect(() => {
    if (!settled || !typingRequested || !takeTypingRequest()) return;
    onTyping();
  }, [onTyping, settled, typingRequested]);
}

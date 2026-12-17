import { requireOptionalNativeModule } from 'expo';

/**
 * Bank texts shared to Finnri ("Share → Finnri" in the messages app, B7 route C).
 *
 * `FinnriShareActivity` keeps the text in the app's private preferences and
 * opens `/sms-inbox`; the link carries no text, so nothing of it reaches logs
 * or the router. The inbox screen takes it from here exactly once and reads it
 * as if it had been pasted (`addReadings(readPastedTexts(text))`). The text
 * stays on the phone unless the person chooses the paid "Read with AI" for it.
 *
 * The link goes through the launch gate like any other (`app/+native-intent.ts`):
 * under the splash or the PIN screen it is held, and the inbox opens once the
 * gate is passed. Only the inbox takes the text, so it can never be read by a
 * screen the PIN screen is guarding.
 */
type SharedTextModule = {
  takeSharedText?: () => { text: string; at: number } | null;
  dropSharedText?: () => void;
};

/** Android only; `null` on iOS, web and Expo Go, where nothing can be shared in. */
const nativeModule = requireOptionalNativeModule<SharedTextModule>('FinnriTheme');

/**
 * A text waiting longer than this is dropped unread: a share that never reached
 * the inbox (signed out, the launch went elsewhere) is not somebody's next
 * visit's business.
 */
export const SHARED_TEXT_MAX_AGE_MS = 30 * 60 * 1000;

/** The in-app path `FinnriShareActivity` opens. */
export const SHARED_TEXT_PATH = '/sms-inbox';

/**
 * The text waiting from a share, or null. Reading clears it, fresh or not, so
 * the same share is never added twice.
 */
export const takeSharedText = (
  now = Date.now(),
  source: SharedTextModule | null = nativeModule
): string | null => {
  let shared: { text: string; at: number } | null | undefined;
  try {
    shared = source?.takeSharedText?.();
  } catch {
    return null;
  }
  if (!shared || typeof shared.text !== 'string' || !shared.text.trim()) return null;
  const age = now - Number(shared.at);
  // Either way round: a clock moved back must not keep a text forever.
  if (!Number.isFinite(age) || Math.abs(age) > SHARED_TEXT_MAX_AGE_MS) return null;
  return shared.text;
};

/** Forgets a waiting text: the person it was shared by has signed out. */
export const dropSharedText = (source: SharedTextModule | null = nativeModule) => {
  try {
    source?.dropSharedText?.();
  } catch {
    // Nothing to drop, or no native side: either way nothing is waiting.
  }
};

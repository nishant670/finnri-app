import { useState } from 'react';

import { useAuthStore } from '@/hooks/use-auth-store';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { loginUser } from '@/lib/auth';
import { getDeviceId } from '@/lib/device';
import { checkLocalSecurityPin, saveLocalSecurityPin } from '@/lib/security';

/**
 * Checks the app-lock PIN (or a fingerprint) for the signed-in person: the
 * cold-start PIN screen (`app/lock.tsx`) and the re-lock over a running app
 * (`components/security/RelockOverlay.tsx`) use the same check.
 *
 * A PIN saved on this phone is checked here; without one, the PIN is checked
 * by signing in again, and saved on success. Changing the PIN and turning the
 * lock off ask with it too (`app/change-pin.tsx`).
 */
export function usePinUnlock({
  onUnlocked,
  onNoUser,
  unreadableMessage = "This phone couldn't read your saved PIN. Try again, or tap Switch account and start again. Your entries are safe.",
}: {
  /** The PIN (or fingerprint) was right. */
  onUnlocked: () => void;
  /** Nobody is signed in any more: send them to sign in. */
  onNoUser: () => void;
  /** What to say when the phone can't give the saved PIN back. */
  unreadableMessage?: string;
}) {
  const { user, setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = async (pin: string) => {
    if (!user) {
      onNoUser();
      return;
    }

    if (pin === 'biometric_success') {
      onUnlocked();
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const check = await checkLocalSecurityPin(user.uuid, pin);
      if (check === 'correct') {
        onUnlocked();
        return;
      }
      if (check === 'wrong') {
        setError('Incorrect PIN.');
        return;
      }

      // Asked of the server, a right PIN can come back wrong (one set in the
      // app lives only on this phone) and count towards a login lock.
      if (check === 'unreadable') {
        setError(unreadableMessage);
        return;
      }

      const identifier = user.email || user.phone;
      if (!identifier) {
        setError('Incorrect PIN.');
        return;
      }

      const deviceId = await getDeviceId();
      const response = await loginUser({
        identifier: identifier,
        pin: pin,
        device_id: deviceId,
      });

      await saveLocalSecurityPin(response.user.uuid, pin);
      setAuth(
        {
          ...response.user,
          has_pin: true,
          biometrics_enabled: user.biometrics_enabled,
          email: identifier.includes('@') ? identifier : user.email,
          phone: identifier.includes('@') ? user.phone : identifier,
          stealth_mode: user.stealth_mode,
        },
        response.token
      );
      onUnlocked();
    } catch (err) {
      setError(
        getFriendlyErrorMessage(
          err,
          "Couldn't unlock. If you've reset your account, tap Switch account."
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  return { handleUnlock, isLoading, error };
}

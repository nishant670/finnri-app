import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AuthPinLoginScreen } from '@/components/auth/AuthPinLoginScreen';
import { AuthPinSetupScreen } from '@/components/auth/AuthPinSetupScreen';
import { OnboardingScreenWrapper } from '@/components/onboarding/OnboardingScreenWrapper';
import { useAuthStore } from '@/hooks/use-auth-store';
import { usePinUnlock } from '@/hooks/use-pin-unlock';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { deleteLocalSecurityPin, saveLocalSecurityPin } from '@/lib/security';

const UNREADABLE_PIN =
    "This phone couldn't read your saved PIN. Try again, or log out from Profile and sign in to set a new one. Your entries are safe.";

/**
 * Sets the app PIN, or turns the lock off (`turnOff`).
 *
 * With a lock on, both first ask what the lock screen asks: the current PIN,
 * or the fingerprint when that unlock is on. Without it, anyone handed an
 * unlocked phone could set a PIN of their own, or drop the lock (BUG-12). The
 * fingerprint is also the way through for someone who forgot the PIN.
 */
export default function ChangePinScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<{ turnOff?: string }>();
    const turnOff = params.turnOff === 'pin' || params.turnOff === 'biometrics' ? params.turnOff : null;
    const { user, updateUser } = useAuthStore();
    // Read once: turning the lock off changes the user this comes from, and the
    // screen must not become "Create your PIN" on its way out.
    const [wasLocked] = React.useState(() => !!(user?.has_pin || user?.biometrics_enabled));
    const [isVerified, setIsVerified] = React.useState(false);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    const switchOff = async () => {
        if (!user?.uuid) return;
        setLoading(true);
        setError(null);
        try {
            if (turnOff === 'pin') {
                await deleteLocalSecurityPin(user.uuid);
                updateUser({ has_pin: false });
            } else {
                updateUser({ biometrics_enabled: false });
            }
            router.back();
        } catch {
            setError("Couldn't turn the lock off. Try again.");
        } finally {
            setLoading(false);
        }
    };

    const unlock = usePinUnlock({
        onUnlocked: () => {
            if (turnOff) void switchOff();
            else setIsVerified(true);
        },
        onNoUser: () => router.replace('/auth'),
        unreadableMessage: UNREADABLE_PIN,
    });

    const handleComplete = async (pin: string) => {
        if (!user?.uuid) {
            setError('Sign in again before setting an app PIN.');
            return;
        }
        setLoading(true);
        setError(null);
        try {
            await saveLocalSecurityPin(user.uuid, pin);
            updateUser({ has_pin: true });
            router.back();
        } catch (error) {
            console.error('Failed to update PIN:', error);
            setError(getFriendlyErrorMessage(error, "Couldn't update your PIN. Try again."));
        } finally {
            setLoading(false);
        }
    };

    // The wrapper sign-in uses: this route has no other safe-area handling, so
    // the keypad's last row sat under the nav bar and the back arrow under the
    // status bar.
    if (wasLocked && !isVerified) {
        return (
            <OnboardingScreenWrapper>
                <AuthPinLoginScreen
                    title={turnOff ? 'Turn off app lock' : 'Change your PIN'}
                    subtitle={user?.has_pin ? 'Enter your current PIN first' : 'Confirm it’s you first'}
                    secondaryLabel="Cancel"
                    onContinue={unlock.handleUnlock}
                    onSecondary={() => router.back()}
                    isLoading={unlock.isLoading || loading}
                    errorMessage={unlock.error ?? error}
                />
            </OnboardingScreenWrapper>
        );
    }

    return (
        <OnboardingScreenWrapper>
            <AuthPinSetupScreen
                onComplete={handleComplete}
                onCancel={() => router.back()}
                isLoading={loading}
                errorMessage={error}
            />
        </OnboardingScreenWrapper>
    );
}

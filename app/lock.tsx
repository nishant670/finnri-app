import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthPinLoginScreen } from '@/components/auth/AuthPinLoginScreen';
import { Colors } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { loginUser } from '@/lib/auth';
import { settleLaunch } from '@/lib/launch-handoff';
import { getDeviceId } from '@/lib/device';
import { unregisterPushDevice } from '@/lib/push-device';
import { markAppOpen } from '@/lib/push-tap';
import { hasLocalSecurityPin, saveLocalSecurityPin, verifyLocalSecurityPin } from '@/lib/security';

export default function LockScreen() {
    const router = useRouter();
    const colorScheme = useColorScheme() ?? 'light';
    const theme = Colors[colorScheme];
    const { user, token, setAuth, clearAuth } = useAuthStore();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const enteredRef = useRef(false);

    const enterApp = () => {
        enteredRef.current = true;
        // The Home this opens takes what the widget handed over on this launch.
        settleLaunch({ toHome: true });
        router.replace('/(tabs)');
        // A push that launched the app has been waiting behind this screen.
        markAppOpen((destination) => router.push(destination));
    };

    // Any other way out (Switch account, an expired session) drops a held tap:
    // it belongs to the person who didn't get past this screen.
    useEffect(() => () => markAppOpen(), []);
    // The same for a widget recording or Type request: dropped, and the launch
    // settled so the next Home (after a sign-in) works normally from then on.
    useEffect(
        () => () => {
            if (!enteredRef.current) settleLaunch({ toHome: false });
        },
        []
    );

    const handleUnlock = async (pin: string) => {
        if (!user) {
            settleLaunch({ toHome: false });
            clearAuth();
            router.replace('/auth');
            return;
        }

        if (pin === 'biometric_success') {
            enterApp();
            return;
        }

        setIsLoading(true);
        setError(null);

        try {
            if (await hasLocalSecurityPin(user.uuid)) {
                if (await verifyLocalSecurityPin(user.uuid, pin)) {
                    enterApp();
                    return;
                }

                setError('Incorrect PIN.');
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
            enterApp();
        } catch (err) {
            setError(getFriendlyErrorMessage(err, "Couldn't unlock. If you've reset your account, tap Switch account."));
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
            <AuthPinLoginScreen
                onContinue={handleUnlock}
                onSecondary={() => {
                    // Whoever signs in next may not be this person: their bills
                    // must stop reaching this phone now, not at the next sign-in.
                    if (token) void unregisterPushDevice(token);
                    settleLaunch({ toHome: false });
                    clearAuth(); // Clear stale user data
                    router.replace('/auth');
                }}
                isLoading={isLoading}
                errorMessage={error}
            />
        </SafeAreaView>
    );
}

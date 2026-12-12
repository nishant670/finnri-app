import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthPinLoginScreen } from '@/components/auth/AuthPinLoginScreen';
import { Colors } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { usePinUnlock } from '@/hooks/use-pin-unlock';
import { settleLaunch } from '@/lib/launch-handoff';
import { unregisterPushDevice } from '@/lib/push-device';
import { markAppOpen } from '@/lib/push-tap';

export default function LockScreen() {
    const router = useRouter();
    const colorScheme = useColorScheme() ?? 'light';
    const theme = Colors[colorScheme];
    const { token, clearAuth } = useAuthStore();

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

    const { handleUnlock, isLoading, error } = usePinUnlock({
        onUnlocked: enterApp,
        onNoUser: () => {
            settleLaunch({ toHome: false });
            clearAuth();
            router.replace('/auth');
        },
    });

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

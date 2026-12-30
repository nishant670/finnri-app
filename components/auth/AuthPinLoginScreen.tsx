import { Colors } from '@/constants/theme';
import { categoryTile } from '@/lib/categories';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { styles } from './styles';
import { ScreenProps } from './types';

import { useAuthStore } from '@/hooks/use-auth-store';
import * as LocalAuthentication from 'expo-local-authentication';

export const AuthPinLoginScreen = ({
  onContinue,
  onSecondary,
  onForgotPin,
  errorMessage,
  isLoading,
  title = 'Welcome back!',
  subtitle = 'Enter your PIN to access finnri',
  secondaryLabel = 'Switch account',
}: ScreenProps) => {
  const { user } = useAuthStore();
  const colorScheme = useColorScheme() ?? 'light';
  const theme = Colors[colorScheme];
  // The illustration's pastel tiles, dimmed for a dark page the way category
  // tiles are; the fixed pastels glared there.
  const tileFill = (color: string, bgColor: string) => categoryTile({ color, bgColor }, colorScheme).background;
  const tileInk = (color: string, bgColor: string) => categoryTile({ color, bgColor }, colorScheme).foreground;
  const [pin, setPin] = React.useState('');
  const [localError, setLocalError] = React.useState<string | null>(null);

  const displayError = localError || errorMessage;

  React.useEffect(() => {
    if (errorMessage) {
      setPin('');
    }
  }, [errorMessage]);

  const handleBiometricAuth = async () => {
    try {
      setLocalError(null);
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();

      if (!hasHardware || !isEnrolled) {
        setLocalError('Biometrics not available or not set up on this device.');
        return;
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Login with Biometrics',
        fallbackLabel: 'Use PIN',
      });

      if (result.success) {
        onContinue('biometric_success');
      }
    } catch {
      setLocalError('Biometric authentication failed.');
    }
  };

  const handleDigitPress = (digit: string) => {
    if (pin.length >= 4 || isLoading) {
      return;
    }
    const nextPin = `${pin}${digit}`;
    setPin(nextPin);
    if (nextPin.length === 4) {
      onContinue(nextPin);
    }
  };

  const handleBackspace = () => {
    if (!pin.length || isLoading) {
      return;
    }
    setPin(pin.slice(0, -1));
  };

  // TalkBack reads a key by its label. Without one the digits read as bare
  // text at best and the backspace icon not at all, so a screen-reader user
  // could not unlock (A11Y-2).
  const keyA11y = (label: string) => ({
    accessibilityRole: 'button' as const,
    accessibilityLabel: label,
    accessibilityState: { disabled: !!isLoading },
  });

  return (
    <ScrollView
      contentContainerStyle={[styles.authScrollContent, { flexGrow: 1, justifyContent: 'center' }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.textSection}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {title}
        </Text>
        <Text style={[styles.subtitle, { color: theme.text, opacity: 0.6 }]}>
          {subtitle}
        </Text>
      </View>

      <View
        style={styles.pinDotsRow}
        accessible
        accessibilityLabel={`PIN, ${pin.length} of 4 digits entered`}
      >
        {[0, 1, 2, 3].map((index) => (
          <View
            key={index}
            style={[
              styles.pinDot,
              {
                borderColor: theme.border,
                backgroundColor: pin.length > index ? theme.accent : theme.card,
              },
            ]}
          />
        ))}
      </View>

      {onForgotPin ? (
        <TouchableOpacity
          style={styles.forgotPinButton}
          onPress={onForgotPin}
          disabled={isLoading}
          {...keyA11y('Forgot PIN?')}
        >
          <Text style={[styles.forgotPinText, { color: theme.accentText }]}>Forgot PIN?</Text>
        </TouchableOpacity>
      ) : null}

      {user?.biometrics_enabled && (
        <TouchableOpacity
          style={styles.faceIdButton}
          onPress={handleBiometricAuth}
          disabled={isLoading}
          {...keyA11y('Login with Biometrics')}
        >
          <View style={[styles.faceIdIconBox, { backgroundColor: tileFill('#E64A19', '#FFF4F1') }]}>
            <MaterialCommunityIcons name="face-recognition" size={22} color={tileInk('#E64A19', '#FFF4F1')} />
          </View>
          <Text style={[styles.faceIdText, { color: theme.text }]}>Login with Biometrics</Text>
        </TouchableOpacity>
      )}

      {/* Error Display */}
      {displayError ? (
        <View
          style={[styles.smartErrorContainer, { marginTop: 20 }]}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          testID="pin-error"
        >
          <View
            style={styles.errorIconBox}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons name="alert-circle" size={18} color="#D32F2F" />
          </View>
          <Text style={styles.smartErrorText} numberOfLines={2}>
            {displayError}
          </Text>
        </View>
      ) : null}

      {/* Loading Indicator */}
      {isLoading && (
        <View style={{ marginTop: 20 }}>
          <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Checking" />
        </View>
      )}

      <View style={styles.keypadGrid}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <TouchableOpacity
            key={digit}
            style={styles.keypadButton}
            onPress={() => handleDigitPress(digit)}
            disabled={isLoading}
            {...keyA11y(digit)}
          >
            <Text style={[styles.keypadDigit, { color: theme.text }]}>{digit}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={styles.keypadButton}
          onPress={() => onSecondary?.()}
          disabled={isLoading}
          {...keyA11y(secondaryLabel)}
        >
          <Text
            style={[
              styles.keypadHelper,
              { color: theme.text, opacity: 0.5 },
              secondaryLabel !== 'Switch account' && { fontSize: 15, opacity: 0.8 },
            ]}
          >
            {secondaryLabel === 'Switch account' ? 'Switch\nAccount' : secondaryLabel}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.keypadButton}
          onPress={() => handleDigitPress('0')}
          disabled={isLoading}
          {...keyA11y('0')}
        >
          <Text style={[styles.keypadDigit, { color: theme.text }]}>0</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.keypadButton}
          onPress={handleBackspace}
          disabled={isLoading}
          {...keyA11y('Delete last digit')}
        >
          <MaterialCommunityIcons name="backspace-outline" size={24} color={theme.text} />
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

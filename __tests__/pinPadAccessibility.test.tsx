import { fireEvent, render, within } from '@testing-library/react-native';
import React from 'react';

import { AuthPinLoginScreen } from '@/components/auth/AuthPinLoginScreen';
import { AuthPinSetupScreen } from '@/components/auth/AuthPinSetupScreen';
import { AppHeader } from '@/components/navigation/AppHeader';

jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: () => ({ user: { biometrics_enabled: true } }),
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn().mockResolvedValue(true),
  isEnrolledAsync: jest.fn().mockResolvedValue(true),
  authenticateAsync: jest.fn().mockResolvedValue({ success: true }),
}));

/**
 * TECH-6 (A11Y-2): the PIN pad had no accessibility labels, so TalkBack could
 * not find a single key and a screen-reader user could not unlock. Every key
 * is found here the way TalkBack finds it: by its label, as a button.
 */
describe('PIN pad for TalkBack', () => {
  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

  it('labels every unlock key and the PIN entered so far', async () => {
    const onContinue = jest.fn();
    const onSecondary = jest.fn();
    const onForgotPin = jest.fn();
    const screen = await render(
      <AuthPinLoginScreen
        onContinue={onContinue}
        onSecondary={onSecondary}
        onForgotPin={onForgotPin}
      />
    );

    for (const digit of digits) {
      expect(screen.getByRole('button', { name: digit })).toBeTruthy();
    }
    expect(screen.getByLabelText('PIN, 0 of 4 digits entered')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '1' }));
    await fireEvent.press(screen.getByRole('button', { name: '9' }));
    expect(screen.getByLabelText('PIN, 2 of 4 digits entered')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete last digit' }));
    expect(screen.getByLabelText('PIN, 1 of 4 digits entered')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '0' }));
    await fireEvent.press(screen.getByRole('button', { name: '4' }));
    await fireEvent.press(screen.getByRole('button', { name: '7' }));
    expect(onContinue).toHaveBeenCalledWith('1047');

    await fireEvent.press(screen.getByRole('button', { name: 'Switch account' }));
    expect(onSecondary).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot PIN?' }));
    expect(onForgotPin).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Login with Biometrics' })).toBeTruthy();
  });

  it('says the keys are unavailable while the PIN is checked, and announces the error', async () => {
    const screen = await render(
      <AuthPinLoginScreen onContinue={jest.fn()} isLoading errorMessage="Wrong PIN. 4 tries left." />
    );

    expect(screen.getByRole('button', { name: '5' }).props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true })
    );
    const error = screen.getByTestId('pin-error');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(within(error).getByText('Wrong PIN. 4 tries left.')).toBeTruthy();
  });

  it('labels the same pad when creating a PIN', async () => {
    const onCancel = jest.fn();
    const screen = await render(<AuthPinSetupScreen onComplete={jest.fn()} onCancel={onCancel} />);

    for (const digit of digits) {
      expect(screen.getByRole('button', { name: digit })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole('button', { name: '3' }));
    expect(screen.getByLabelText('PIN, 1 of 4 digits entered')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete last digit' }));
    expect(screen.getByLabelText('PIN, 0 of 4 digits entered')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('AppHeader for TalkBack', () => {
  it('labels the back button and the right icon', async () => {
    const onBack = jest.fn();
    const onRightPress = jest.fn();
    const screen = await render(
      <AppHeader title="Goal" onBack={onBack} rightIcon="dots-horizontal" onRightPress={onRightPress} />
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(onBack).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
    expect(onRightPress).toHaveBeenCalled();
  });

  it('lets a caller name its buttons', async () => {
    const screen = await render(
      <AppHeader
        title="Events"
        onBack={jest.fn()}
        backAccessibilityLabel="Close"
        rightIcon="plus"
        onRightPress={jest.fn()}
        rightAccessibilityLabel="New event"
      />
    );

    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New event' })).toBeTruthy();
  });
});

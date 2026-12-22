import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

import {
  DirectionChip,
  FormInput,
  PrimaryModalButton,
  SplitModal,
} from '@/components/split/primitives/SplitPrimitives';
import { SplitFriendChip } from '@/components/split/rows/SplitFriendChip';
import { TText } from '@/components/split/primitives/themed-interop';
import {
  SETTLEMENT_PAYMENT_MODES,
  type SettlementDirection,
  type SettlementPaymentMode,
  type SplitFriend,
} from '@/lib/splits';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { PressableView } from '@/components/ui/PressableView';
import { formatMoney } from '@/lib/money';
import { upiPayUrl } from '@/lib/split-share';

type SplitSettlementModalProps = {
  visible: boolean;
  saving: boolean;
  friends: SplitFriend[];
  friendId: number | null;
  direction: SettlementDirection;
  amount: string;
  date: string;
  notes: string;
  paymentMode: SettlementPaymentMode | null;
  /** Save was pressed without a payment method. */
  paymentModeMissing?: boolean;
  errorMessage: string | null;
  onChangeFriend: (id: number) => void;
  onChangeDirection: (direction: SettlementDirection) => void;
  onChangePaymentMode: (mode: SettlementPaymentMode) => void;
  onChangeAmount: (value: string) => void;
  onChangeDate: (value: string) => void;
  onChangeNotes: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
};

export function SplitSettlementModal({
  visible,
  saving,
  friends,
  friendId,
  direction,
  amount,
  date,
  notes,
  paymentMode,
  paymentModeMissing = false,
  errorMessage,
  onChangeFriend,
  onChangeDirection,
  onChangePaymentMode,
  onChangeAmount,
  onChangeDate,
  onChangeNotes,
  onSave,
  onClose,
}: SplitSettlementModalProps) {
  const theme = useThemeTokens().colors;

  // B5: paying a friend who saved a UPI ID. Finnri only opens the user's UPI
  // app; nothing is recorded until they say the payment went through.
  const friend = friends.find((candidate) => candidate.id === friendId) ?? null;
  const payAmount = Number(amount.replace(/,/g, ''));
  const canPayByUpi =
    direction === 'user_paid_friend' &&
    Boolean(friend?.upi_id) &&
    Number.isFinite(payAmount) &&
    payAmount > 0;
  const awaitingReturn = useRef(false);
  const [askPaid, setAskPaid] = useState(false);
  const [upiError, setUpiError] = useState<string | null>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && awaitingReturn.current) {
        awaitingReturn.current = false;
        setAskPaid(true);
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!visible) {
      awaitingReturn.current = false;
      setAskPaid(false);
      setUpiError(null);
    }
  }, [visible]);

  const payByUpi = async () => {
    if (!friend?.upi_id) return;
    setUpiError(null);
    setAskPaid(false);
    onChangePaymentMode('upi');
    awaitingReturn.current = true;
    try {
      await Linking.openURL(
        upiPayUrl({ upiId: friend.upi_id, payeeName: friend.name, amount: payAmount })
      );
    } catch {
      awaitingReturn.current = false;
      setUpiError('No UPI app opened. Pay the way you usually do, then save this settlement.');
    }
  };

  return (
    <SplitModal
      visible={visible}
      title="Record Settlement"
      errorMessage={errorMessage}
      onClose={onClose}>
      <View className="gap-2">
        <TText className="text-xs" style={{ color: theme.muted }}>
          Friend
        </TText>
        <View className="flex-row flex-wrap gap-2">
          {friends.map((friend) => (
            <SplitFriendChip
              key={friend.id}
              friend={friend}
              selectedId={friendId}
              onSelect={onChangeFriend}
            />
          ))}
        </View>
      </View>
      <View className="flex-row gap-2">
        <DirectionChip
          label="Friend paid"
          selected={direction === 'friend_paid_user'}
          onPress={() => onChangeDirection('friend_paid_user')}
        />
        <DirectionChip
          label="You paid"
          selected={direction === 'user_paid_friend'}
          onPress={() => onChangeDirection('user_paid_friend')}
        />
      </View>
      <View className="gap-2">
        <TText
          className="text-xs"
          style={{ color: paymentModeMissing ? theme.negative : theme.muted }}>
          How was it paid?
        </TText>
        <View className="flex-row flex-wrap gap-2">
          {SETTLEMENT_PAYMENT_MODES.map((option) => (
            <DirectionChip
              key={option.value}
              label={option.label}
              selected={paymentMode === option.value}
              onPress={() => onChangePaymentMode(option.value)}
              fill={false}
              invalid={paymentModeMissing}
            />
          ))}
        </View>
        {paymentModeMissing ? (
          <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2">
            <MaterialCommunityIcons name="alert-circle-outline" size={16} color={theme.negative} />
            <TText className="flex-1 text-sm" style={{ color: theme.negative }}>
              Select a payment method (UPI, Cash, …) to save this settlement.
            </TText>
          </View>
        ) : null}
      </View>
      <FormInput
        label="Amount"
        value={amount}
        onChangeText={onChangeAmount}
        keyboardType="decimal-pad"
      />
      <FormInput label="Date" value={date} onChangeText={onChangeDate} />
      <FormInput label="Notes" value={notes} onChangeText={onChangeNotes} multiline />
      {askPaid ? (
        <View
          testID="settle-upi-question"
          accessibilityLiveRegion="polite"
          className="gap-3 rounded-2xl border p-4"
          style={{ borderColor: theme.border, backgroundColor: theme.card }}>
          <TText className="text-base font-semibold" style={{ color: theme.text }}>
            Did {formatMoney(payAmount)} reach {friend?.name.split(/\s+/)[0] ?? 'them'}?
          </TText>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <PrimaryModalButton label="Yes, save it" loading={saving} onPress={onSave} />
            </View>
            <PressableView
              accessibilityRole="button"
              onPress={() => setAskPaid(false)}
              pressedStyle={{ opacity: 0.6 }}
              className="items-center justify-center px-4">
              <TText className="text-sm font-semibold" style={{ color: theme.muted }}>
                Not yet
              </TText>
            </PressableView>
          </View>
        </View>
      ) : null}
      {canPayByUpi && !askPaid ? (
        <PressableView
          testID="settle-pay-by-upi"
          accessibilityRole="button"
          accessibilityLabel={`Pay ${formatMoney(payAmount)} by UPI`}
          onPress={() => void payByUpi()}
          pressedStyle={{ opacity: 0.7 }}
          className="flex-row items-center justify-center gap-2 rounded-full border py-3"
          style={{ borderColor: theme.accent }}>
          <MaterialCommunityIcons name="qrcode" size={18} color={theme.accent} />
          <TText className="text-base font-semibold" style={{ color: theme.accentText }}>
            Pay {formatMoney(payAmount)} by UPI
          </TText>
        </PressableView>
      ) : null}
      {upiError ? (
        <TText className="text-sm" style={{ color: theme.negative }}>
          {upiError}
        </TText>
      ) : null}
      {askPaid ? null : (
        <PrimaryModalButton label="Save settlement" loading={saving} onPress={onSave} />
      )}
    </SplitModal>
  );
}

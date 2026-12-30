import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { PeoplePickerModal } from '@/components/split/modals/PeoplePickerModal';
import { SplitFriendFormModal } from '@/components/split/SplitFriendFormModal';
import { SheetInput, SheetLabel } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { firstName } from '@/lib/emi-payer';
import { includeBilledQuestion, type EMIPayerDraft } from '@/lib/emi-payer-form';
import { formatMoney } from '@/lib/money';
import { createSplitFriend, fetchSplitFriends, type SplitFriend } from '@/lib/splits';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * The friend who pays an EMI back, and their terms: who, how much a month, an
 * optional extra on the first month for a fee, and the day they pay by.
 *
 * Shared by the new-plan form and the sheet that adds or changes the payer on
 * a plan that already exists, so both ask the same things in the same words.
 *
 * Blank fields follow the card: the amount is what the card bills and the day
 * is the instalment's own. The placeholders say so, which is why nothing here
 * has to be typed for the common case.
 */
export function EMIPayerFields({
  draft,
  onChange,
  cardMonthlyAmount,
  monthsVary = false,
  feeIncluded = false,
  billedCount = 0,
  friendLocked = false,
}: {
  draft: EMIPayerDraft;
  onChange: (next: EMIPayerDraft) => void;
  /** What the card bills each month, when the plan is known. */
  cardMonthlyAmount?: number;
  /** The card bills a different amount each month, so blank follows each one. */
  monthsVary?: boolean;
  /** A fee is already in the card's first month, so blank passes it on. */
  feeIncluded?: boolean;
  /** Instalments the card has already billed: asks whether the friend owes those too. */
  billedCount?: number;
  /** The friend cannot be swapped: months or payments are recorded against them. */
  friendLocked?: boolean;
}) {
  const theme = useThemeTokens().colors;
  const [pickerVisible, setPickerVisible] = useState(false);
  const name = draft.friendName ? firstName(draft.friendName) : 'They';

  return (
    <View>
      <SheetLabel>Who is paying?</SheetLabel>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel={draft.friendName ? `Paying: ${draft.friendName}. Change` : 'Pick who is paying'}
        disabled={friendLocked}
        onPress={() => setPickerVisible(true)}
        pressedStyle={{ opacity: 0.7 }}
        className="h-14 flex-row items-center rounded-[18px] border px-4"
        style={{ backgroundColor: theme.background, borderColor: theme.border }}>
        <MaterialCommunityIcons
          name="account-outline"
          size={20}
          color={theme.accent}
          style={{ marginRight: 8 }}
        />
        <TText
          className="min-w-0 flex-1 text-base"
          numberOfLines={1}
          style={{ fontFamily: Fonts.body, color: draft.friendName ? theme.text : theme.muted }}>
          {draft.friendName || 'Pick a friend'}
        </TText>
        {friendLocked ? null : (
          <MaterialCommunityIcons name="chevron-right" size={22} color={theme.muted} />
        )}
      </PressableView>

      <SheetLabel>{name === 'They' ? 'They pay each month' : `${name} pays each month`}</SheetLabel>
      <SheetInput
        value={draft.monthlyAmount}
        onChangeText={(monthlyAmount) => onChange({ ...draft, monthlyAmount })}
        placeholder={
          monthsVary
            ? 'What the card bills each month'
            : cardMonthlyAmount ? `Same as the card: ${formatMoney(cardMonthlyAmount)}` : 'Same as the card bills'
        }
        keyboardType="decimal-pad"
        icon="currency-inr"
      />

      <SheetLabel>Extra on the first month (optional)</SheetLabel>
      <SheetInput
        value={draft.firstMonthExtra}
        onChangeText={(firstMonthExtra) => onChange({ ...draft, firstMonthExtra })}
        placeholder={
          feeIncluded && !draft.monthlyAmount.trim()
            ? 'The card’s fee is already included'
            : 'A processing fee, if any'
        }
        keyboardType="decimal-pad"
        icon="currency-inr"
      />

      <SheetLabel>Pay by, day of the month</SheetLabel>
      <SheetInput
        value={draft.payByDay}
        onChangeText={(payByDay) => onChange({ ...draft, payByDay: payByDay.replace(/\D/g, '').slice(0, 2) })}
        placeholder="Same day the card bills"
        keyboardType="number-pad"
        icon="calendar-outline"
      />

      {billedCount > 0 ? (
        <View className="mt-4 flex-row items-center gap-3">
          <TText
            className="min-w-0 flex-1 text-sm"
            style={{ fontFamily: Fonts.body, color: theme.text }}>
            {includeBilledQuestion(billedCount, name === 'They' ? 'your friend' : name)}
          </TText>
          <HapticSwitch
            accessibilityLabel="Add the EMIs already billed"
            value={draft.includeBilled}
            onValueChange={(includeBilled) => onChange({ ...draft, includeBilled })}
          />
        </View>
      ) : null}

      {pickerVisible ? (
        <EMIPayerPicker
          selectedFriendId={draft.friendId}
          onPick={(friend) => {
            onChange({ ...draft, friendId: friend.id, friendName: friend.name });
            setPickerVisible(false);
          }}
          onClose={() => setPickerVisible(false)}
        />
      ) : null}
    </View>
  );
}

/**
 * The splits people picker, asked for one friend.
 *
 * It loads the friend list itself: this form opens from a card's screen, where
 * nothing else needs the user's split friends.
 */
function EMIPayerPicker({
  selectedFriendId,
  onPick,
  onClose,
}: {
  selectedFriendId: number | null;
  onPick: (friend: SplitFriend) => void;
  onClose: () => void;
}) {
  const { token } = useAuthStore();
  const [friends, setFriends] = useState<SplitFriend[]>([]);
  const [search, setSearch] = useState('');
  const [formVisible, setFormVisible] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const loaded = await fetchSplitFriends(token);
      setFriends(loaded.filter((friend) => !friend.archived));
    } catch {
      // An empty list still leaves "Add someone new", which is a way through.
      setFriends([]);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveFriend = async () => {
    if (!token || saving) return;
    if (!name.trim()) {
      setFormError('Add their name.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const friend = await createSplitFriend(token, {
        name: name.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
      });
      setFormVisible(false);
      onPick(friend);
    } catch (error) {
      setFormError(getFriendlyErrorMessage(error, 'Unable to add this friend right now.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PeoplePickerModal
        target={{ kind: 'payer' }}
        friends={friends}
        contacts={[]}
        contactsPermissionStatus={null}
        contactsAccessPrivileges={null}
        contactsLoading={false}
        searchQuery={search}
        selectedFriendIds={selectedFriendId ? [selectedFriendId] : []}
        selectedContactIds={[]}
        saving={false}
        onChangeSearchQuery={setSearch}
        onToggleFriend={(friendId) => {
          const friend = friends.find((candidate) => candidate.id === friendId);
          if (friend) onPick(friend);
        }}
        onToggleContact={() => undefined}
        onRequestContactsAccess={() => undefined}
        onCreateFriend={() => {
          // What was typed into the search is most likely the name.
          setName(search.trim());
          setPhone('');
          setEmail('');
          setFormError(null);
          setFormVisible(true);
        }}
        onClose={onClose}
        onSave={() => undefined}
      />
      <SplitFriendFormModal
        visible={formVisible}
        isEditing={false}
        errorMessage={formError}
        saving={saving}
        name={name}
        phone={phone}
        email={email}
        onChangeName={setName}
        onChangePhone={setPhone}
        onChangeEmail={setEmail}
        onSave={() => void saveFriend()}
        onClose={() => setFormVisible(false)}
      />
    </>
  );
}

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  fetchFriendReminders,
  friendRemindersLine,
  OWED_ROW_MIN,
  remindsFriend,
  updateFriendReminders,
  type FriendReminders,
} from '@/lib/split-share';

const TText = cssInterop(ThemedText, { className: 'style' });

/**
 * The friendly-reminders switch on a friend's page (SPL-AUTOREMIND).
 *
 * - They owe the user ₹100+: the user's own reminders for them, on by default.
 * - The user owes them, and they are on Finnri: whether Finnri may remind the
 *   user. Turning it off is never told to the friend.
 *
 * Nothing shows until the settings load. The user's own switch shows at any
 * balance they aren't owing, so they can turn reminders off ahead of time; the
 * other only for ₹100 or more owed to a friend on Finnri. The line under it
 * names who is reminded and, from the server's amount, when Friend's EMI
 * already reminds on its own.
 */
export function FriendRemindersRow({
  friendId,
  friendName,
  netBalance,
}: {
  friendId: number;
  friendName: string;
  netBalance: number;
}) {
  const theme = useThemeTokens().colors;
  const token = useAuthStore((state) => state.token);
  const { alert } = useAppDialog();
  const [settings, setSettings] = useState<FriendReminders | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) return;
    let live = true;
    setSettings(null);
    fetchFriendReminders(token, friendId)
      .then((loaded) => {
        if (live) setSettings(loaded);
      })
      .catch(() => {
        // An older server, or offline: the page works without the switch.
      });
    return () => {
      live = false;
    };
  }, [friendId, token]);

  if (!settings) return null;
  // The user owes them: the switch is about reminders to the user, only for a
  // friend on Finnri and ₹100 or more. Otherwise it is the user's own switch,
  // which can be turned off at any balance.
  const owing = netBalance < 0;
  if (owing && (netBalance > -OWED_ROW_MIN || settings.reminders_to_me === undefined)) return null;
  const side = owing ? 'owing' : 'owed';

  const firstName = friendName.trim().split(/\s+/)[0] || friendName;
  const value = side === 'owed' ? settings.auto_remind : settings.reminders_to_me !== false;
  const title = side === 'owed' ? 'Friendly reminders' : `Reminders about ${firstName}`;

  const change = async (next: boolean) => {
    if (!token || saving) return;
    const before = settings;
    setSettings(side === 'owed' ? { ...settings, auto_remind: next } : { ...settings, reminders_to_me: next });
    setSaving(true);
    try {
      setSettings(
        await updateFriendReminders(
          token,
          friendId,
          side === 'owed' ? { auto_remind: next } : { reminders_to_me: next }
        )
      );
    } catch (error) {
      setSettings(before);
      await alert({
        title: "Couldn't change reminders",
        message: error instanceof Error ? error.message : 'Try again in a moment.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View
      className="mt-6 flex-row items-center gap-4 rounded-2xl border px-4 py-3"
      style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <MaterialCommunityIcons name="bell-ring-outline" size={22} color={theme.mutedStrong} />
      <View className="flex-1">
        <TText className="text-base" style={{ color: theme.text }}>
          {title}
        </TText>
        <TText className="mt-1 text-sm leading-5" style={{ color: theme.muted }}>
          {friendRemindersLine(side, friendName, remindsFriend(settings), {
            balance: netBalance,
            remindAmount: settings.remind_amount,
          })}
        </TText>
      </View>
      <HapticSwitch
        accessibilityLabel={title}
        value={value}
        disabled={saving}
        onValueChange={(next) => void change(next)}
      />
    </View>
  );
}

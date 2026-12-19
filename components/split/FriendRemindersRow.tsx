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
 * Nothing shows until the settings load, and nothing shows at all for a
 * balance under ₹100 or a friend not on Finnri whom the user owes.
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

  if (!settings || Math.abs(netBalance) < OWED_ROW_MIN) return null;
  const side = netBalance > 0 ? 'owed' : 'owing';
  if (side === 'owing' && settings.reminders_to_me === undefined) return null;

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
          {friendRemindersLine(side, friendName, settings.on_finnri)}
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

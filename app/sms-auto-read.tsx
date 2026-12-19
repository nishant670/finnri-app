import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TrayHeader } from '@/components/tray/TrayParts';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { track } from '@/lib/analytics';
import { haptics } from '@/lib/haptics';
import { PRIVACY_URL } from '@/lib/legal';
import { BACKFILL_DAYS, requestSmsAccess, turnOnAutoRead } from '@/lib/sms-auto-read';

type Point = { icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string; body: string };

/**
 * Play's "prominent disclosure" for reading bank texts (B7 route A): what is
 * read, why, that the texts stay on the phone and how to turn it off, all
 * before Android's own permission prompt, which appears only after "Allow".
 * Keep the words in step with docs/sms-inbox/PLAY_DECLARATION_ROUTE_A.md and
 * the privacy policy.
 */
const DISCLOSURE_POINTS: Point[] = [
  {
    icon: 'bank-outline',
    title: 'What Finnri reads',
    body: `Only bank, card and UPI alerts, the texts from business senders like HDFCBK or SBIUPI that say money was debited or credited. The last ${BACKFILL_DAYS} days now, then new ones each time you open Finnri.`,
  },
  {
    icon: 'account-off-outline',
    title: 'What it leaves alone',
    body: 'Texts from people, one-time codes and offers are skipped on your phone and never kept.',
  },
  {
    icon: 'cellphone-lock',
    title: 'Your texts stay on your phone',
    body: "They are read on this phone, free, and never sent to Finnri's servers. When you keep a payment, only its entry is saved: amount, date, payee, category and account. Not the text.",
  },
  {
    icon: 'check-circle-outline',
    title: 'Nothing is saved until you keep it',
    body: 'Each payment waits in Bank texts for you to keep or ignore. The one exception to "stays on your phone": a text Finnri couldn\'t read, which you can choose to send to Finnri\'s AI reader, for credits.',
  },
  {
    icon: 'toggle-switch-off-outline',
    title: 'Turn it off any time',
    body: 'Profile → Bank texts → Read bank texts. Turning it off stops the reading and deletes the texts still waiting for review from this phone. You can also remove the SMS permission in Android settings.',
  },
];

export default function SmsAutoReadScreen() {
  const router = useRouter();
  const owner = useAuthStore((state) => state.user?.uuid ?? null);
  const { colors } = useThemeTokens();
  const dialog = useAppDialog();
  const bottomInset = useBottomInset(16);
  const [busy, setBusy] = useState(false);

  const allow = async () => {
    if (!owner || busy) return;
    setBusy(true);
    try {
      const access = await requestSmsAccess();
      if (access !== 'granted') {
        track('sms_auto_read', access);
        if (access === 'blocked') {
          const open = await dialog.confirm({
            title: 'SMS access is off for Finnri',
            message:
              'Android won\'t ask again. To let Finnri read bank texts, open Settings → Permissions → SMS and choose Allow.',
            confirmLabel: 'Open Settings',
            cancelLabel: 'Not now',
            tone: 'info',
          });
          if (open) void Linking.openSettings();
        }
        return;
      }
      track('sms_auto_read', 'on');
      const result = await turnOnAutoRead(owner);
      haptics.saved();
      const found =
        result.status === 'read' ? result.summary.added + result.summary.unreadable : null;
      if (found) track('sms_texts_added', 'auto');
      router.replace({
        pathname: '/sms-inbox',
        params: { from: 'auto_read', ...(found == null ? null : { read: String(found) }) },
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top']}>
      <TrayHeader title="Read bank texts" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText variant="screenTitle" accessibilityRole="header">
          Let Finnri draft your bank payments
        </ThemedText>
        <ThemedText variant="body" style={{ color: colors.muted }}>
          With your OK, Finnri reads the bank, card and UPI alerts in your SMS and turns each
          payment into a draft for you to check. It needs Android&apos;s SMS permission for that.
        </ThemedText>
        {DISCLOSURE_POINTS.map((point) => (
          <View key={point.title} style={styles.point}>
            <MaterialCommunityIcons name={point.icon} size={22} color={colors.accent} />
            <View style={styles.flex}>
              <ThemedText variant="bodyStrong">{point.title}</ThemedText>
              <ThemedText variant="caption" style={{ color: colors.muted }}>
                {point.body}
              </ThemedText>
            </View>
          </View>
        ))}
        <PressableView
          accessibilityRole="link"
          onPress={() => void Linking.openURL(PRIVACY_URL)}
          pressedStyle={styles.pressed}
          style={styles.policy}>
          <ThemedText variant="caption" style={[styles.link, { color: colors.muted }]}>
            Read the privacy policy
          </ThemedText>
        </PressableView>
      </ScrollView>
      <View
        style={[
          styles.footer,
          { paddingBottom: bottomInset, borderTopColor: colors.border },
        ]}>
        <Button
          label="Allow and read bank texts"
          icon="message-text-outline"
          loading={busy}
          disabled={!owner}
          onPress={() => void allow()}
        />
        <Button
          label="Not now"
          variant="outline"
          disabled={busy}
          onPress={() => {
            track('sms_auto_read', 'declined');
            router.back();
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16 },
  point: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  policy: { alignSelf: 'flex-start', paddingVertical: 4 },
  link: { textDecorationLine: 'underline' },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 10, borderTopWidth: 1 },
  pressed: { opacity: 0.7 },
});

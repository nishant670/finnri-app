import { useFocusEffect, useRouter, useScrollToTop } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTabBarSpace } from '@/components/FloatingTabBar';
import { describeWaiting } from '@/components/home/OfflineQueueCard';
import { SettingsRow, SettingsSection } from '@/components/profile/SettingsRow';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { RoundButton } from '@/components/ui/RoundButton';
import { CARD_RADIUS, SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { TintedBlock, useBlockScroll } from '@/components/ui/TintedBlock';
import { useAppSettingsStore } from '@/hooks/use-app-settings-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useHasPassed } from '@/hooks/use-has-passed';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { appVersionLabel } from '@/lib/app-version';
import { logoutSession } from '@/lib/auth';
import { describeAccess, fetchBillingStatus, type BillingStatus } from '@/lib/billing';
import { userDisplayName } from '@/lib/display-name';
import { fetchFirstWeek, setFirstWeekOff } from '@/lib/first-week';
import { clearGuestUpgradeSnooze } from '@/lib/guest-upgrade';
import { getMonogram } from '@/lib/monogram';
import { dropAllQueued, flushQueued, listQueued } from '@/lib/offline-queue';
import { unregisterPushDevice } from '@/lib/push-device';

/**
 * The tinted block behind the top, as board R35-Profile-Tab draws it: 170
 * from the top of a phone with a 40 status bar, so 130 under it. It holds the
 * title and the upper part of the name card.
 */
const PROFILE_BLOCK = 130;

/** The drawn gap between the page's last line and the floating bar. */
const GAP_ABOVE_BAR = 16;

/**
 * Identity, plan, security, support — and nothing else.
 *
 * Budgets, Subscriptions and the calculators used to sit here as feature
 * tiles, which put the paid features three taps inside a settings drawer next
 * to the logout button. They live in the Money tab now; what is left is the
 * four things a profile is actually for.
 */

export default function ProfileScreen() {
  const { colors, shadows, tints } = useThemeTokens();
  const router = useRouter();
  const { user, token, clearAuth, updateUser } = useAuthStore();
  const dialog = useAppDialog();
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null);
  const [isBillingLoading, setIsBillingLoading] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const scrollRef = useRef<Animated.ScrollView>(null);
  useScrollToTop(scrollRef);
  // The block behind the title leaves with the page; the bar floats over its end.
  const { scrollY, onScroll } = useBlockScroll();
  const tabBarSpace = useTabBarSpace();

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    // Saves waiting on this phone (BL-17) only ever send with this account's
    // session, so they are sent now or discarded on purpose, never left behind.
    const owner = user?.uuid;
    if (owner && token) {
      await flushQueued(token, owner).catch(() => undefined);
      const left = await listQueued(owner);
      if (left.length > 0) {
        const discard = await dialog.confirm({
          title: 'Saves still on this phone',
          message: `${describeWaiting(left)} couldn't be sent yet. Logging out discards them, and they may not be in Finnri. Stay signed in to send them when you're online.`,
          confirmLabel: 'Log out and discard',
          cancelLabel: 'Stay signed in',
          tone: 'danger',
        });
        if (!discard) {
          setIsLoggingOut(false);
          return;
        }
        await dropAllQueued(owner);
      }
    }
    if (token) {
      // A connection failure must not trap the person in the account. Clear
      // the device either way; the server call revokes the token when online.
      await unregisterPushDevice(token);
      await logoutSession(token).catch(() => undefined);
    }
    clearAuth();
    // The next session on this device starts as a guest again, and it deserves
    // to be asked about backing its data up rather than inheriting a snooze the
    // previous account left behind.
    void clearGuestUpgradeSnooze();
    router.replace('/auth');
  };
  const isGuest = !!user?.is_guest;

  useFocusEffect(
    useCallback(() => {
      if (!token) {
        setBillingStatus(null);
        return;
      }
      setIsBillingLoading(true);
      fetchBillingStatus(token)
        .then(setBillingStatus)
        .catch(() => setBillingStatus(null))
        .finally(() => setIsBillingLoading(false));
    }, [token])
  );

  const { smartSorting, setSmartSorting } = useAppSettingsStore();
  /** B3: the first-week tips switch, saved on the server (it stops the pushes too). */
  const firstWeekOn = !user?.first_week_off;
  // The switch is only for someone the ritual applies to: in their first
  // week, or who turned it off. Everybody else (every account older than the
  // feature, and all of them while the server has it off) never sees it.
  const [firstWeekApplies, setFirstWeekApplies] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!token) {
        setFirstWeekApplies(false);
        return undefined;
      }
      let live = true;
      fetchFirstWeek(token)
        .then((week) => {
          if (live) setFirstWeekApplies(week.active || week.off);
        })
        .catch(() => {
          // Not knowing leaves the row as it was.
        });
      return () => {
        live = false;
      };
    }, [token])
  );
  const showFirstWeekSwitch = firstWeekApplies || !!user?.first_week_off;
  const toggleFirstWeek = async (on: boolean) => {
    if (!token) return;
    updateUser({ first_week_off: !on });
    try {
      updateUser({ first_week_off: await setFirstWeekOff(token, !on) });
    } catch (error) {
      updateUser({ first_week_off: on });
      void dialog.alert({
        title: 'Not saved',
        message: getFriendlyErrorMessage(error, 'Could not change first-week tips. Try again.'),
        tone: 'error',
      });
    }
  };
  const displayName = userDisplayName(user?.username);
  const monogram = getMonogram(displayName);
  const hasEmail = !!user?.email?.trim();
  /*
   * Name and email only. The dot also waited for a phone number, but the
   * phone field is hidden until SMS sign-in exists, so it could never clear
   * (a bug noted in the design review).
   */
  const isProfileIncomplete = !user?.username?.trim() || !hasEmail;

  /**
   * One fact, one line — and the fact has to be the one the balance is in.
   *
   * This was a progress bar plus "12/50 used today", "38 daily left" and
   * "214 total credits left" — four renderings of one number, two of which
   * were the same number subtracted from different things. What a user wants
   * off this screen is whether they can run another AI capture right now.
   *
   * The line that replaced them called that one fact "AI actions", which it is
   * not: a capture costs several credits, so "50 AI actions left" promised ten
   * times the captures it could pay for. Everything else in the app — the
   * credit card on Home, the billing screen, the out-of-credits prompt — says
   * credits, and so does this now. At zero the number has nothing left to
   * report, so the line points at the way out instead, which differs for a
   * guest.
   */
  const credits = billingStatus?.credits;
  // An expired trial with no paid plan does not refill tomorrow — the balance
  // stays at zero until a pass is bought, so "they reset tomorrow" is false.
  // Read so the line redraws the moment the trial runs out.
  useHasPassed(credits?.trial_expires_at);
  const access = describeAccess(billingStatus);
  const creditLine = isBillingLoading
    ? 'Checking your balance'
    : !credits || credits.daily_limit <= 0
      ? 'Plans, credits and lifetime quote'
      : credits.daily_credits_remaining > 0
        ? `${credits.daily_credits_remaining} AI credits left today`
        : isGuest
          ? 'No AI credits left today — sign in for more'
          : access.kind === 'ended'
            ? access.ended.kind === 'pass'
              ? `${access.ended.planName} ${access.ended.refunded ? 'refunded' : 'ended'} — choose a pass to use AI`
              : 'Free trial ended — choose a pass to use AI'
            : 'No AI credits left today — they reset tomorrow';

  const contact = [user?.email, user?.phone].filter((value) => value?.trim()).join(' · ');
  const signIn = () => router.push('/auth?mode=link');
  // A raised card: white on the ground, lifted by a soft shadow in light and
  // by a hairline in dark.
  const raised = [styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised];

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <TintedBlock height={PROFILE_BLOCK} line scrollY={scrollY} />
      {/* The title has no background of its own: the block shows through. */}
      <View style={styles.header}>
        <ThemedText accessibilityRole="header" numberOfLines={1} variant="tabTitle" style={styles.title}>
          Profile
        </ThemedText>
        <RoundButton icon="sparkle" accessibilityLabel="App mood" onPress={() => router.push('/app-mood')} />
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + GAP_ABOVE_BAR }]}>
        <View style={[raised, styles.identity]}>
          {user?.profile_photo_uri ? (
            <Image source={{ uri: user.profile_photo_uri }} style={styles.avatar} resizeMode="cover" />
          ) : (
            <View
              accessible
              accessibilityLabel={`${displayName} monogram`}
              style={[styles.avatar, styles.monogram, { backgroundColor: tints.food[0] }]}>
              <ThemedText style={[styles.monogramText, { color: tints.food[1] }]}>{monogram}</ThemedText>
            </View>
          )}
          <View style={styles.identityText}>
            <ThemedText numberOfLines={1} style={styles.name}>
              {displayName}
            </ThemedText>
            {contact ? (
              <ThemedText tone="muted" numberOfLines={1} style={styles.contact}>
                {contact}
              </ThemedText>
            ) : isGuest ? (
              <ThemedText tone="muted" numberOfLines={1} style={styles.contact}>
                Not signed in
              </ThemedText>
            ) : null}
          </View>
          <View>
            <Button
              label="Edit"
              variant="soft"
              height={44}
              accessibilityLabel={isProfileIncomplete ? 'Edit profile, incomplete' : 'Edit profile'}
              onPress={() => router.push('/edit-profile')}
              style={styles.editButton}
            />
            {isProfileIncomplete ? (
              <View
                pointerEvents="none"
                style={[styles.dot, { backgroundColor: colors.warning, borderColor: colors.card }]}
              />
            ) : null}
          </View>
        </View>

        {/* The one thing a guest most needs from this screen, so it opens the
            screen rather than closing it. Signing out is an exit and earns the
            bottom of the page; signing in is an invitation and does not. The
            whole card is the button, as the row was; the pill inside it is
            where the eye and the thumb go. */}
        {isGuest ? (
          <PressableView
            accessibilityRole="button"
            onPress={signIn}
            style={[raised, styles.signIn]}
            pressedStyle={styles.pressed}>
            <View style={styles.signInTop}>
              <View style={[styles.signInTile, { backgroundColor: colors.soft }]}>
                <LineIcon name="user" size={21} color={colors.accentInk} strokeWidth={1.9} />
              </View>
              <View style={styles.identityText}>
                <ThemedText style={styles.signInTitle}>Sign in / Create account</ThemedText>
                <ThemedText tone="muted" style={styles.contact}>
                  Keep your data safe and unlock more AI credits
                </ThemedText>
              </View>
            </View>
            <Button label="Sign in" height={48} onPress={signIn} />
          </PressableView>
        ) : null}

        {/* What uses AI credits and AI usage are one level down, in Plans &
            credits. */}
        <SettingsSection title="Plan & AI" style={styles.section}>
          <SettingsRow
            icon="creation"
            lineIcon="crown"
            tileTone="accent"
            title="Plans & credits"
            subtitle={creditLine}
            onPress={() => router.push('/billing')}
          />
          <SettingsRow
            icon="auto-fix"
            lineIcon="sparkle"
            title="Smart Sorting"
            subtitle="Auto-apply AI category, tag and payment suggestions"
            divider
            accessory={<HapticSwitch accessibilityLabel="Smart Sorting" value={smartSorting} onValueChange={setSmartSorting} />}
          />
        </SettingsSection>
        {isGuest ? (
          <ThemedText tone="muted" style={styles.note}>
            Create an account before subscribing so your plan and credits stay with you.
          </ThemedText>
        ) : null}

        {/* P38: the two tools people look for in Profile. Calculators also
            sit on Money and Export in the Transactions ⋯; App mood stays on
            the header's button (P35 declined). A subtitle stays only where it
            says something the title doesn't. */}
        <SettingsSection title="App" style={styles.section}>
          {showFirstWeekSwitch ? (
            <SettingsRow
              icon="calendar-star"
              lineIcon="bulb"
              title="First-week tips"
              subtitle="Day 1, 3 and 7 tips and your first-week recap"
              accessory={
                <HapticSwitch
                  accessibilityLabel="First-week tips"
                  value={firstWeekOn}
                  onValueChange={(on) => void toggleFirstWeek(on)}
                />
              }
            />
          ) : null}
          <SettingsRow
            icon="message-text-outline"
            lineIcon="inbox"
            title="Bank texts"
            subtitle="Paste bank alerts to log them; read free on your phone"
            divider={showFirstWeekSwitch}
            onPress={() => router.push({ pathname: '/sms-inbox', params: { from: 'settings' } })}
          />
          <SettingsRow
            icon="calculator-variant-outline"
            lineIcon="calc"
            title="Calculators"
            onPress={() => router.push('/tools')}
            divider
          />
          <SettingsRow
            icon="tray-arrow-up"
            lineIcon="share"
            title="Export your data"
            onPress={() => router.push({ pathname: '/transactions', params: { export: '1' } })}
            divider
          />
        </SettingsSection>

        <SettingsSection title="Security" style={styles.section}>
          <SettingsRow
            icon="shield-check-outline"
            lineIcon="lock"
            title="Security & privacy"
            onPress={() => router.push('/security')}
          />
        </SettingsSection>

        <SettingsSection title="Support" style={styles.section}>
          <SettingsRow
            icon="help-circle-outline"
            lineIcon="help"
            title="Help & support"
            onPress={() => router.push('/help-support')}
          />
          <SettingsRow
            icon="message-text-outline"
            lineIcon="pencil"
            title="Feedback & ideas"
            onPress={() => router.push({ pathname: '/feedback', params: { from: 'Profile' } })}
            divider
          />
          <SettingsRow
            icon="information-outline"
            lineIcon="heart"
            title="About Finnri"
            onPress={() => router.push('/about-finnri')}
            divider
          />
        </SettingsSection>

        {/* Sign out — last thing on the screen, where a destructive action
            belongs. A guest sees the sign-in invitation up top instead. */}
        {isGuest ? null : (
          <PressableView
            accessibilityRole="button"
            accessibilityLabel="Log out of Finnri"
            disabled={isLoggingOut}
            onPress={() => void handleLogout()}
            style={[raised, styles.logout]}
            pressedStyle={styles.pressed}>
            <View style={[styles.logoutTile, { backgroundColor: colors.negativeSurface }]}>
              {isLoggingOut ? (
                <ActivityIndicator size="small" color={colors.negative} />
              ) : (
                <LineIcon name="out" size={19} color={colors.negative} strokeWidth={1.9} />
              )}
            </View>
            <ThemedText variant="cardTitle" tone="negative">
              Log out
            </ThemedText>
          </PressableView>
        )}

        {/* The version is read rather than written: this line was a typed
            literal and had drifted three major versions ahead of the build,
            and it is the one string a user might quote back in a bug report. */}
        <ThemedText tone="muted" style={styles.footer}>
          Finnri v{appVersionLabel} · Handmade with love
        </ThemedText>
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  // As `TabHeader` lays a tab's title out: 56 tall, 16 before the title, 10
  // after the 44 button so its 40 circle sits 12 from the edge.
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 10,
  },
  title: {
    flex: 1,
  },
  content: {
    paddingHorizontal: SCREEN_GUTTER,
  },
  card: {
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 8,
    padding: 16,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  monogram: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
  },
  identityText: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
  },
  contact: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  editButton: {
    paddingLeft: 17,
    paddingRight: 17,
  },
  dot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  signIn: {
    gap: 12,
    marginTop: 12,
    padding: 14,
  },
  signInTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  signInTile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  section: {
    marginTop: 14,
  },
  note: {
    marginTop: 8,
    marginHorizontal: 4,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  logout: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    paddingHorizontal: 14,
  },
  logoutTile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    marginTop: 18,
    marginHorizontal: 4,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.7,
  },
});

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { UploadChoice } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import type { EMILetterState } from '@/hooks/use-emi-letter';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * Picks a bank's EMI letter, PDF or screenshots, and shows how reading it went.
 * Shared by the new-EMI form, which reads as soon as one is picked, and the
 * plan screen, which asks first.
 */
export function EMILetterPicker({
  letter,
  readOnPick,
  hint,
  onLeave,
}: {
  letter: EMILetterState;
  readOnPick: boolean;
  /** What to say while there is nothing else to say. */
  hint: string;
  /** Closes the sheet this is in, before another screen opens. */
  onLeave?: () => void;
}) {
  const { colors } = useThemeTokens();
  const [password, setPassword] = useState('');
  const { source, read, isReading, error, needsPassword } = letter;

  // Not kept a moment longer than the request needed it.
  useEffect(() => {
    if (!needsPassword) setPassword('');
  }, [needsPassword]);

  const pick = async (kind: 'pdf' | 'screenshots') => {
    const picked = await letter.pick(kind);
    if (picked && readOnPick) void letter.readSource(picked);
  };

  return (
    <View>
      {source ? (
        <View
          testID="emi-letter-picked"
          style={[styles.picked, { backgroundColor: colors.background, borderColor: colors.border }]}>
          <MaterialCommunityIcons
            name={source.kind === 'pdf' ? 'file-pdf-box' : 'image-multiple-outline'}
            size={20}
            color={colors.accent}
          />
          <ThemedText numberOfLines={1} style={[styles.name, { color: colors.text }]}>
            {source.kind === 'pdf'
              ? source.name
              : `${source.files.length} screenshot${source.files.length === 1 ? '' : 's'}`}
          </ThemedText>
          {isReading ? (
            <ActivityIndicator testID="emi-letter-reading" color={colors.accent} />
          ) : (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel="Remove this letter"
              hitSlop={12}
              onPress={letter.reset}
              pressedStyle={{ opacity: 0.6 }}>
              <MaterialCommunityIcons name="close-circle" size={20} color={colors.muted} />
            </PressableView>
          )}
        </View>
      ) : (
        <View style={styles.choices}>
          <UploadChoice
            testID="emi-letter-pdf"
            icon="file-pdf-box"
            label="PDF"
            what="EMI letter"
            onPress={() => void pick('pdf')}
          />
          <UploadChoice
            testID="emi-letter-screenshots"
            icon="image-multiple-outline"
            label="Screenshots"
            what="EMI letter"
            onPress={() => void pick('screenshots')}
          />
        </View>
      )}

      {needsPassword && source?.kind === 'pdf' ? (
        <View testID="emi-letter-password" style={styles.passwordRow}>
          <View style={[styles.password, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="File password"
              placeholderTextColor={colors.muted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              // A document key, not an account credential.
              autoComplete="off"
              textContentType="none"
              style={[styles.passwordInput, { color: colors.text }]}
            />
          </View>
          <PressableView
            accessibilityRole="button"
            accessibilityLabel="Open the letter"
            disabled={!password || isReading}
            onPress={() => void letter.readSource(source, password)}
            pressedStyle={{ opacity: 0.8 }}
            style={[styles.open, { backgroundColor: password ? colors.accent : colors.secondary }]}>
            <ThemedText style={[styles.openLabel, { color: password ? colors.onAccent : colors.muted }]}>
              Open
            </ThemedText>
          </PressableView>
        </View>
      ) : null}

      {read?.warnings.map((warning) => (
        <View key={warning} style={styles.warning}>
          <MaterialCommunityIcons name="alert-outline" size={16} color={colors.warning} />
          <ThemedText style={[styles.note, styles.flex, { color: colors.text }]}>{warning}</ThemedText>
        </View>
      ))}

      <ThemedText
        testID="emi-letter-hint"
        accessibilityLiveRegion="polite"
        style={[styles.note, styles.hint, { color: error ? colors.negative : colors.muted }]}>
        {error ?? (isReading ? 'Reading the letter…' : hint)}
      </ThemedText>
      {error && letter.creditBlocked ? (
        <PressableView
          accessibilityRole="link"
          hitSlop={10}
          onPress={() => {
            onLeave?.();
            router.push('/billing');
          }}
          style={styles.plans}
          pressedStyle={{ opacity: 0.6 }}>
          <ThemedText style={[styles.openLabel, { color: colors.accentText }]}>See plans</ThemedText>
        </PressableView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  choices: { flexDirection: 'row', gap: 12 },
  picked: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  name: { flex: 1, minWidth: 0, fontFamily: Fonts.body, fontSize: 14, lineHeight: 20 },
  passwordRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  password: { flex: 1, height: 48, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, justifyContent: 'center' },
  passwordInput: { fontFamily: Fonts.body, fontSize: 15 },
  open: { height: 48, borderRadius: 24, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  openLabel: { fontFamily: Fonts.title, fontSize: 13, lineHeight: 18 },
  warning: { marginTop: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  note: { fontFamily: Fonts.body, fontSize: 12, lineHeight: 17 },
  hint: { marginTop: 8 },
  plans: { alignSelf: 'flex-start', marginTop: 4 },
});

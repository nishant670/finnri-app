import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { RevealScrollView } from '@/components/ui/RevealScrollView';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/** What is behind one line of an account page: the block that used to be on it. */
export function AccountSectionSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useThemeTokens();
  const { height } = useWindowDimensions();
  const bottom = useBottomInset(24);
  return (
    <AnimatedBottomSheet
      visible={visible}
      onClose={onClose}
      // The setup rows and "Your own" are typed into here.
      avoidKeyboard
      sheetStyle={[styles.sheet, { backgroundColor: colors.background, maxHeight: height * 0.85 }]}>
      <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
      <View style={styles.head}>
        <ThemedText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </ThemedText>
        <SheetCloseButton onPress={onClose} />
      </View>
      <RevealScrollView
        style={styles.scroll}
        // A row's Save must save on the first tap, keyboard up (P62).
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottom }]}>
        {children}
      </RevealScrollView>
    </AnimatedBottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 8, marginBottom: 8 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 8,
    paddingBottom: 8,
  },
  title: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: 16 },
});

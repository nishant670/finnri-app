import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { type ActiveSection } from '@/components/split/primitives/SplitChrome';
import { ThemedText } from '@/components/themed-text';
import { RoundButton } from '@/components/ui/RoundButton';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type SplitHeaderProps = {
  loading: boolean;
  searchVisible: boolean;
  activeSection: ActiveSection;
  onToggleSearch: () => void;
  onCreate: () => void;
};

/**
 * The Splits tab's header (board R33-Splits-Tab): the tab's name, then search
 * and the add button for the section, as raised round buttons. It has no
 * background of its own: it sits on the page's tinted block.
 */
export function SplitHeader({
  loading,
  searchVisible,
  activeSection,
  onToggleSearch,
  onCreate,
}: SplitHeaderProps) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.header}>
      <ThemedText accessibilityRole="header" numberOfLines={1} variant="tabTitle" style={styles.title}>
        Splits
      </ThemedText>
      {loading ? <ActivityIndicator color={colors.muted} /> : null}
      <RoundButton
        icon={searchVisible ? 'x' : 'search'}
        accessibilityLabel={searchVisible ? 'Hide split search' : 'Search splits'}
        onPress={onToggleSearch}
      />
      <RoundButton
        icon={activeSection === 'activity' ? 'users' : 'addfriend'}
        accessibilityLabel={activeSection === 'activity' ? 'Create split group' : 'Add split friend'}
        onPress={onCreate}
        style={styles.second}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
    minWidth: 0,
  },
  // The drawing sets the two buttons a little apart: 22 between their targets.
  second: {
    marginLeft: 14,
  },
});

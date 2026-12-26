import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StateView } from '@/components/ui/StateView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * An old or mistyped link. Without this file expo-router shows its own page,
 * whose Sitemap button crashes a release build.
 */
export default function NotFoundScreen() {
  const router = useRouter();
  const { colors } = useThemeTokens();
  return (
    <SafeAreaView style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
      <StateView
        icon="link-variant-off"
        title="This page isn’t here"
        message="The link may be old or mistyped."
        actionLabel="Go back"
        onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
    </SafeAreaView>
  );
}

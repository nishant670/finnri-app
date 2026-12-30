import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ReceiptViewer } from '@/components/transactions/ReceiptViewer';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { ListRow } from '@/components/ui/ListRow';
import { Fonts } from '@/constants/theme';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { isPdfAttachment, resolveAttachmentForDisplay } from '@/lib/uploads';

/** The bank's letter kept with an EMI, one row a page. Only its owner can open it. */
export function EMIPlanLetterCard({ files, title }: { files: string[]; title: string }) {
  const { colors } = useThemeTokens();
  const { token } = useAuthStore();
  const dialog = useAppDialog();
  const [opening, setOpening] = useState<number | null>(null);
  const [image, setImage] = useState<string | null>(null);

  const open = async (file: string, index: number) => {
    if (!token || opening !== null) return;
    setOpening(index);
    try {
      const url = await resolveAttachmentForDisplay(token, file);
      // There is no PDF renderer in the app, so a PDF goes to the system's.
      if (isPdfAttachment(file)) await WebBrowser.openBrowserAsync(url);
      else setImage(url);
    } catch (error) {
      void dialog.alert({
        title: 'Letter unavailable',
        message: getFriendlyErrorMessage(error, 'This letter could not be opened right now.'),
        tone: 'error',
      });
    } finally {
      setOpening(null);
    }
  };

  return (
    <View testID="emi-plan-letter">
      <ThemedText style={[styles.heading, { color: colors.text }]}>Bank’s letter</ThemedText>
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {files.map((file, index) => (
          <ListRow
            key={file}
            icon={isPdfAttachment(file) ? 'file-pdf-box' : 'file-image-outline'}
            hue={colors.accent}
            title={files.length === 1 ? 'Open the letter' : `Page ${index + 1}`}
            meta={opening === index ? 'Opening…' : undefined}
            divider={index > 0}
            chevron
            onPress={() => void open(file, index)}
          />
        ))}
      </View>
      <ReceiptViewer
        visible={image !== null}
        uri={image}
        subtitle={`${title} · Bank’s letter`}
        onClose={() => setImage(null)}
        onShareError={() =>
          void dialog.alert({
            title: 'Could not share',
            message: 'The letter could not be shared right now.',
            tone: 'error',
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 32, fontFamily: Fonts.title, fontSize: 18, lineHeight: 26 },
  list: { marginTop: 12, borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
});

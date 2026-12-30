import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useRef, useState } from 'react';

import { useAuthStore } from '@/hooks/use-auth-store';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { MAX_EMI_LETTER_PAGES, readEMILetter, type EMILetterRead } from '@/lib/emi-letter';
import { EMIPlanApiError } from '@/lib/emi-plans';
import type { StatementUploadSource } from '@/lib/statements';

/** Picking a bank's EMI letter and, when asked, reading it. */
export function useEMILetter({ onRead }: { onRead?: (read: EMILetterRead) => void } = {}) {
  const { token } = useAuthStore();
  const [source, setSource] = useState<StatementUploadSource | null>(null);
  const [read, setRead] = useState<EMILetterRead | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [creditBlocked, setCreditBlocked] = useState(false);
  // A letter taken away, or another picked, while one was being read.
  const attempt = useRef(0);

  const reset = useCallback(() => {
    attempt.current += 1;
    setSource(null);
    setRead(null);
    setIsReading(false);
    setError(null);
    setNeedsPassword(false);
    setCreditBlocked(false);
  }, []);

  const readSource = async (picked: StatementUploadSource, password?: string) => {
    if (!token) return;
    attempt.current += 1;
    const mine = attempt.current;
    setIsReading(true);
    setError(null);
    setCreditBlocked(false);
    try {
      const result = await readEMILetter(token, picked, password);
      if (mine !== attempt.current) return;
      setRead(result);
      setNeedsPassword(false);
      onRead?.(result);
    } catch (readError) {
      if (mine !== attempt.current) return;
      const code = readError instanceof EMIPlanApiError ? readError.code : undefined;
      setNeedsPassword(code === 'statement_password_required' || code === 'statement_password_incorrect');
      setCreditBlocked(code === 'insufficient_ai_credits' || code === 'daily_ai_limit_reached');
      setError(getFriendlyErrorMessage(readError, 'Unable to read that letter right now.'));
    } finally {
      if (mine === attempt.current) setIsReading(false);
    }
  };

  /** Returns what was picked, or null when the picker was closed. */
  const pick = async (kind: StatementUploadSource['kind']): Promise<StatementUploadSource | null> => {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: kind === 'pdf' ? 'application/pdf' : 'image/*',
        multiple: kind !== 'pdf',
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return null;
      if (kind !== 'pdf' && result.assets.length > MAX_EMI_LETTER_PAGES) {
        setError(`Choose up to ${MAX_EMI_LETTER_PAGES} screenshots at a time.`);
        return null;
      }
      const picked: StatementUploadSource =
        kind === 'pdf'
          ? { kind, uri: result.assets[0].uri, name: result.assets[0].name ?? 'emi-letter.pdf' }
          : {
              kind,
              files: result.assets.map((asset, index) => ({
                uri: asset.uri,
                name: asset.name ?? `emi-letter-${index + 1}.jpg`,
                mimeType: asset.mimeType,
              })),
            };
      reset();
      setSource(picked);
      return picked;
    } catch {
      setError('That file could not be opened. Please try again.');
      return null;
    }
  };

  return { source, read, isReading, error, needsPassword, creditBlocked, pick, readSource, reset };
}

export type EMILetterState = ReturnType<typeof useEMILetter>;

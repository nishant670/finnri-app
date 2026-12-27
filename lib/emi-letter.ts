import { File } from 'expo-file-system';

import { readApiError } from './api-error';
import { EMIPlanApiError, type EMIInstallment, type EMIPlan } from './emi-plans';
import { withNormalizedPayer } from './emi-payer';
import { toAmount } from './money';
import type { StatementUploadSource } from './statements';
import { API_BASE_URL } from './transactions';
import {
  discardPreparedUpload,
  prepareReceiptScanImage,
  ReceiptPhotoTooLargeError,
  uploadAttachment,
  type PreparedUpload,
} from './uploads';

/**
 * A bank's EMI letter: the PDF or screenshots a bank sends when a purchase is
 * turned into instalments. Any bank's: the server's reader copies the facts and
 * works out whatever the letter leaves out. See `internal/http/emi_letter*.go`.
 *
 * Reading saves nothing. The files are uploaded only when the EMI is saved, and
 * stay with it as the record.
 */

/** The server's limit for one letter. */
export const MAX_EMI_LETTER_PAGES = 8;

export type EMILetterMonth = {
  date: string;
  principal: number;
  interest: number;
  /** GST on the interest. */
  charges: number;
  /** What the card bills, before any one-off fee. */
  amount: number;
};

export type EMILetterRead = {
  issuer: string;
  card_last4: string;
  merchant: string;
  principal: number;
  /** Null when the letter neither says nor implies one. */
  annual_rate_pct: number | null;
  tenure_months: number;
  emi_amount: number;
  purchased_on: string;
  first_installment: string;
  gst_pct: number;
  processing_fee: number;
  fee_with_gst: number;
  schedule: EMILetterMonth[];
  schedule_source: 'letter' | 'worked_out' | '';
  warnings: string[];
  /** The user's card with the letter's last four digits. */
  account_id: number | null;
  /** A purchase already logged for this amount: the EMI replaces it. */
  source_entry: {
    id: number;
    title: string;
    merchant: string;
    category: string;
    date: string;
    amount: number;
  } | null;
  /** An EMI already in Finnri this letter looks to be about. */
  existing_plan: {
    id: number;
    account_id: number;
    title: string;
    principal: number;
    has_letter: boolean;
  } | null;
  credits_charged?: number;
};

/** What a letter adds to a plan beyond the amount, rate and months. */
export type EMILetterTerms = {
  schedule?: EMILetterMonth[];
  emi_amount?: number;
  gst_pct?: number;
  fee_with_gst?: number;
  letter_files?: string[];
};

const letterCodeMessages: Record<string, string> = {
  statement_password_required: 'This file has a password. Enter it to open the letter.',
  statement_password_incorrect: "That password didn't open the file. Check your bank's format and try again.",
  invalid_statement_pdf: 'That file is not a PDF Finnri can read.',
  statement_unreadable: 'That PDF looks like a scan. Try screenshots of it instead.',
  not_an_emi_letter: "This doesn't look like an EMI letter, and no credits were used. Fill in the details below, or try another file.",
  emi_letter_read_failed: "The AI service couldn't read that just now, and no credits were used. Please try again.",
  emi_letter_reader_unavailable: 'Reading letters is not available right now. Fill in the details below.',
  unsupported_statement_image: 'Use JPEG, PNG or WebP screenshots.',
  too_many_statement_images: `Choose up to ${MAX_EMI_LETTER_PAGES} screenshots at a time.`,
  statement_images_too_large: 'Those screenshots are too large. Crop them or choose fewer.',
  request_body_too_large: 'That file is too large.',
  daily_ai_limit_reached: "You've reached today's AI limit. Fill in the details below, or read the letter tomorrow.",
  insufficient_ai_credits: "You don't have enough AI credits left to read this letter. You can fill in the details below for free.",
};

const letterError = async (response: Response, fallback: string) => {
  const error = await readApiError(response, fallback);
  const known = error.code ? letterCodeMessages[error.code] : undefined;
  return new EMIPlanApiError(known ?? error.message, error.status, error.code, error.fields);
};

const normalizeRead = (read: EMILetterRead): EMILetterRead => ({
  ...read,
  principal: toAmount(read.principal),
  emi_amount: toAmount(read.emi_amount),
  processing_fee: toAmount(read.processing_fee),
  fee_with_gst: toAmount(read.fee_with_gst),
  gst_pct: Number(read.gst_pct) || 0,
  schedule: (read.schedule ?? []).map((month) => ({
    date: month.date,
    principal: toAmount(month.principal),
    interest: toAmount(month.interest),
    charges: toAmount(month.charges),
    amount: toAmount(month.amount),
  })),
  warnings: read.warnings ?? [],
});

/**
 * Reads a picked letter. Nothing is saved, and a file that is not about an EMI
 * costs nothing. A PDF password is sent for this one request and never stored.
 */
export const readEMILetter = async (
  token: string,
  source: StatementUploadSource,
  password?: string
): Promise<EMILetterRead> => {
  const body = new FormData();
  const prepared: PreparedUpload[] = [];
  try {
    if (source.kind === 'pdf') {
      body.append('file', new File(source.uri) as unknown as Blob);
      if (password) body.append('password', password);
    } else {
      for (const page of source.files) {
        // Re-encoded: the reader takes no HEIC, and refuses very large photos.
        const image = await prepareReceiptScanImage(page.uri);
        prepared.push(image);
        body.append('images', image.file as unknown as Blob);
      }
    }
    const response = await fetch(`${API_BASE_URL}/v1/emi-letters/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body,
    });
    if (!response.ok) throw await letterError(response, 'Unable to read that letter right now.');
    return normalizeRead((await response.json()) as EMILetterRead);
  } catch (error) {
    if (error instanceof ReceiptPhotoTooLargeError) {
      throw new EMIPlanApiError(letterCodeMessages.statement_images_too_large, 413, error.code);
    }
    throw error;
  } finally {
    prepared.forEach(discardPreparedUpload);
  }
};

/**
 * What each picked letter has uploaded so far. A save that failed is tried
 * again with the same URLs, which is also how the server knows it is the same
 * save and not a second EMI.
 */
const uploaded = new WeakMap<StatementUploadSource, Map<string, string>>();

/** Uploads the letter's pages, in order, to be kept with the EMI. */
export const uploadEMILetter = async (
  token: string,
  source: StatementUploadSource
): Promise<string[]> => {
  const done = uploaded.get(source) ?? new Map<string, string>();
  uploaded.set(source, done);
  const pages =
    source.kind === 'pdf'
      ? [{ uri: source.uri, mimeType: 'application/pdf' }]
      : source.files.map((file) => ({ uri: file.uri, mimeType: file.mimeType }));
  const urls: string[] = [];
  for (const page of pages) {
    const url = done.get(page.uri) ?? (await uploadAttachment(token, page.uri, page.mimeType, { noun: 'letter' }));
    done.set(page.uri, url);
    urls.push(url);
  }
  return urls;
};

/**
 * Keeps a letter with an EMI that already exists. With `read`, the months the
 * card has not billed yet are also corrected from it.
 */
export const addEMIPlanLetter = async (
  token: string,
  planId: number,
  letterFiles: string[],
  read?: EMILetterRead
): Promise<EMIPlan> => {
  const response = await fetch(`${API_BASE_URL}/v1/emi-plans/${planId}/letter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      letter_files: letterFiles,
      ...(read
        ? {
            update_months: true,
            principal: read.principal,
            annual_rate_pct: read.annual_rate_pct ?? 0,
            first_installment: read.first_installment,
            ...letterTerms(read, { includeFee: true }),
          }
        : null),
    }),
  });
  if (!response.ok) throw await letterError(response, 'Unable to save that letter right now.');
  return withNormalizedPayer((await response.json()) as EMIPlan);
};

/** The letter's terms to send with a plan. `edited` drops the bank's own months. */
export const letterTerms = (
  read: EMILetterRead,
  { includeFee, edited = false }: { includeFee: boolean; edited?: boolean }
): EMILetterTerms => ({
  ...(!edited && read.schedule.length > 0 ? { schedule: read.schedule } : null),
  ...(!edited && read.emi_amount > 0 ? { emi_amount: read.emi_amount } : null),
  ...(read.gst_pct > 0 ? { gst_pct: read.gst_pct } : null),
  ...(includeFee && read.fee_with_gst > 0 ? { fee_with_gst: read.fee_with_gst } : null),
});

/**
 * Whether the card bills a different amount from month to month, beyond the
 * last month's rounding: GST on a shrinking interest, or a fee up front. A
 * friend paying the whole EMI then pays what each month bills.
 */
export const emiMonthsVary = (
  installments?: Pick<EMIInstallment, 'amount' | 'charges_part'>[] | null
): boolean => {
  const months = installments ?? [];
  if (months.some((month) => Number(month.charges_part ?? 0) > 0)) return true;
  const amounts = months.slice(0, -1).map((month) => Number(month.amount));
  return amounts.length > 0 && Math.max(...amounts) - Math.min(...amounts) >= 1;
};

/** Enough was read to show months and save without typing them. */
export const letterIsComplete = (read: EMILetterRead) =>
  read.principal > 0 && read.tenure_months > 0 && read.schedule.length > 0;

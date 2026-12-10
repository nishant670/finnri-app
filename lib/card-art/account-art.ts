import type { Account } from '@/lib/accounts';
import { normalizeAccountType } from '@/lib/accounts';

import { drawingMarks, penFor, type Mark } from './drawings';
import { CARD_TONES, isCardTone, type CardTone, type CardToneKind } from './tones';

/*
 * Every account drawn like the credit cards (Money tab audit, section 2 and
 * decision 3): one object per account type, in the same pen and the same four
 * mood tones. A bank account is a passbook, a debit card a pale card with tap
 * waves, UPI a phone and a code, a wallet a stitched wallet, cash two notes
 * and coins, pay later a torn bill and a clock, anything else an envelope.
 * Credit cards keep their own drawings (`cardArtFor`).
 *
 * The motifs are ported from the audit's mockups (docs/money-audit/
 * money-tab-audit.html, `M`), drawn in the sketch-card box (342×216) with the
 * picture on the right and the text on the left. No logos, no bank marks, and
 * never the Finnri mark.
 */

export type AccountArtKind = 'bank' | 'debit' | 'upi' | 'wallet' | 'cash' | 'card' | 'paylater' | 'other';

export type AccountArt = {
  kind: AccountArtKind;
  tone: CardToneKind;
  /** A credit card's own drawing (catalogue product or plain texture). */
  drawing?: string;
  portrait: boolean;
};

/** Which object an account is drawn as. */
export function accountArtKind(account: Pick<Account, 'type' | 'credit_kind'>): AccountArtKind {
  const type = normalizeAccountType(account.type);
  if (type === 'credit_card') return account.credit_kind === 'pay_later' ? 'paylater' : 'card';
  if (type === 'debit_card') return 'debit';
  if (type === 'bank' || type === 'upi' || type === 'wallet' || type === 'cash') return type;
  return 'other';
}

/**
 * The look each type starts with, picked so neighbouring objects differ on the
 * Accounts list: the passbook tinted, the debit card pale (so it never reads as
 * a credit card), UPI deep, the wallet solid.
 */
export const DEFAULT_ACCOUNT_LOOK: Record<Exclude<AccountArtKind, 'card'>, CardToneKind> = {
  bank: 'tint',
  debit: 'pale',
  upi: 'deep',
  wallet: 'solid',
  cash: 'pale',
  paylater: 'tint',
  other: 'tint',
};

/*
 * The look is stored in the account's existing `color` field as
 * "look:<tone>", so no server change was needed. Anything else there — the
 * hex colours older builds saved, an empty string — means "the type's own
 * look". Older builds show "look:…" as an unknown colour and keep it.
 */
const LOOK_PREFIX = 'look:';

export function encodeLook(tone: CardToneKind) {
  return `${LOOK_PREFIX}${tone}`;
}

/** The look stored in `color`, or null for an old colour or none. */
export function parseLook(color: string | null | undefined): CardToneKind | null {
  const value = (color ?? '').trim().toLowerCase();
  if (!value.startsWith(LOOK_PREFIX)) return null;
  const tone = value.slice(LOOK_PREFIX.length);
  return isCardTone(tone) ? tone : null;
}

export const LOOK_LABELS: Record<CardToneKind, string> = {
  deep: 'Deep',
  solid: 'Solid',
  tint: 'Tint',
  pale: 'Pale',
};

export const LOOKS: CardToneKind[] = CARD_TONES;

/**
 * The tone a non-card account is drawn in: the look the user picked, else its
 * type's own.
 */
export function accountLook(account: Pick<Account, 'type' | 'credit_kind' | 'color'>): CardToneKind {
  const picked = parseLook(account.color);
  if (picked) return picked;
  const kind = accountArtKind(account);
  return kind === 'card' ? 'deep' : DEFAULT_ACCOUNT_LOOK[kind];
}

type CardArtLike = { tone: CardToneKind; drawing: string; portrait: boolean };

/**
 * What an account is drawn as. Credit cards pass their card art in (from
 * `cardArtFor`, which already applies a picked look); every other type is
 * its own object.
 */
export function accountArtFrom(
  account: Pick<Account, 'type' | 'credit_kind' | 'color'>,
  cardArt?: CardArtLike
): AccountArt {
  const kind = accountArtKind(account);
  if (kind === 'card' && cardArt) {
    return { kind, tone: cardArt.tone, drawing: cardArt.drawing, portrait: cardArt.portrait };
  }
  // A card with no art to hand (the Add screen before a card is picked) is
  // drawn plain, the way an unlinked card is.
  if (kind === 'card') return { kind, tone: accountLook(account), drawing: 'hairlines', portrait: false };
  return { kind, tone: accountLook(account), portrait: false };
}

// ---------------------------------------------------------------------------
// Drawings

type Pen = ReturnType<typeof penFor>;
type Motif = (pen: Pen, t: CardTone) => Mark[];

const MOTIFS: Record<Exclude<AccountArtKind, 'card'>, Motif> = {
  // A passbook front: the bank's pediment, four columns, the steps, and the
  // one highlight under it. The ruled lines on the left are the page.
  bank: (pen, t) => [
    ...pen('M206 104L262 70L318 104Z', { fill: t.hl, fillOp: 0.1 }),
    ...pen('M262 85a5 5 0 1 0 .1 0'),
    ...pen('M210 111H314'),
    ...[224, 246, 278, 300].flatMap((x) => pen(`M${x - 4} 117V166M${x + 4} 117V166`, { w: 1.1 })),
    ...pen('M208 172H316M200 180H324'),
    ...pen('M194 192C230 185 292 185 332 193', { w: 2.2, color: t.hl, ghost: false }),
    ...pen('M150 128h34M150 142h26M150 156h34', { w: 0.9, op: 0.5, ghost: false }),
  ],
  // Tap waves: a debit card is a way to pay, not money owed.
  debit: (pen, t) => [
    ...pen('M250 104a40 40 0 0 1 0 56'),
    ...pen('M268 90a60 60 0 0 1 0 84', { op: 0.85 }),
    ...pen('M286 76a80 80 0 0 1 0 112', { w: 2.2, color: t.hl, ghost: false }),
    ...pen('M304 62a100 100 0 0 1 0 140', { op: 0.6 }),
    ...pen('M322 50a118 118 0 0 1 0 164', { op: 0.4 }),
  ],
  // A phone showing a code. The UPI app's name stays plain text.
  upi: (pen, t) => [
    ...pen('M242 66h40a10 10 0 0 1 10 10v104a10 10 0 0 1-10 10h-40a10 10 0 0 1-10-10v-104a10 10 0 0 1 10-10Z'),
    ...pen('M256 76h12', { w: 1.1 }),
    ...pen('M242 92h14v14h-14ZM268 92h14v14h-14ZM242 118h14v14h-14Z'),
    ...pen('M247 97h4v4h-4ZM273 97h4v4h-4ZM247 123h4v4h-4Z', { w: 1, fill: t.hl, fillOp: 0.5, ghost: false }),
    ...pen('M268 118h5v5h-5ZM277 125h5v5h-5ZM269 129h4v4h-4Z', { w: 0.9, ghost: false }),
    ...pen('M236 146H288', { w: 2.2, color: t.hl, ghost: false }),
    ...pen('M302 96l12-6M304 128h14M302 160l12 6', { w: 1.1, op: 0.7 }),
    ...pen('M254 166h16', { w: 1, op: 0.6, ghost: false }),
  ],
  // A stitched wallet with its clasp.
  wallet: (pen, t) => [
    ...pen('M204 92v-10a8 8 0 0 1 8-8h84l14 18', { op: 0.7 }),
    ...pen('M200 92h112a12 12 0 0 1 12 12v68a12 12 0 0 1-12 12h-112a12 12 0 0 1-12-12v-68a12 12 0 0 1 12-12Z'),
    ...pen('M204 100h104a8 8 0 0 1 8 8v60a8 8 0 0 1-8 8h-104a8 8 0 0 1-8-8v-60a8 8 0 0 1 8-8Z', {
      w: 0.9,
      op: 0.6,
      dash: '4 4',
      ghost: false,
    }),
    ...pen('M324 126h-34a12 12 0 0 0 0 24h34', { w: 1.6 }),
    ...pen('M291 134.5a3.5 3.5 0 1 0 .1 0', { w: 2, color: t.hl, ghost: false }),
  ],
  // Two notes and two coins; the rupee sign on the front note is the highlight.
  cash: (pen, t) => [
    { k: 'group', transform: 'rotate(9 262 126) translate(6 -8)', marks: pen('M206 96h112v60h-112Z', { op: 0.55 }) },
    {
      k: 'group',
      transform: 'rotate(-8 262 126)',
      marks: [
        ...pen('M206 96h112v60h-112Z'),
        ...pen('M262 112a14 14 0 1 0 .1 0', { op: 0.8 }),
        ...pen('M256 119h12M256 124h12M258 119c8 0 8 10 0 10h-2l8 9', { w: 1.2, color: t.hl, ghost: false }),
        ...pen('M214 104h8M302 148h8', { w: 1, op: 0.6, ghost: false }),
      ],
    },
    ...pen('M294 180a15 6 0 1 0 30 0a15 6 0 1 0-30 0M294 180v7a15 6 0 0 0 30 0v-7'),
    ...pen('M286 192a15 6 0 1 0 30 0', { op: 0.6 }),
  ],
  // A torn bill and a clock: buy now, settle on a date.
  paylater: (pen, t) => [
    ...pen('M222 62h72v118l-9-7l-9 7l-9-7l-9 7l-9-7l-9 7l-9-7l-9 7Z'),
    ...pen('M234 82h48M234 96h36M234 110h48M234 124h28', { w: 1, op: 0.65, ghost: false }),
    ...pen('M304 132a22 22 0 1 0 .1 0', { fill: t.hl, fillOp: 0.12 }),
    ...pen('M304 142v12l8 6', { w: 2.2, color: t.hl, ghost: false }),
  ],
  // An envelope: money kept somewhere that is none of the above.
  other: (pen, t) => [
    ...pen('M204 92h116v78h-116Z'),
    ...pen('M204 92L262 134L320 92', { op: 0.85 }),
    ...pen('M204 170L246 128M320 170L278 128', { w: 1, op: 0.55 }),
    ...pen('M262 134a7 7 0 1 0 .1 0', { w: 2.2, color: t.hl, fill: t.hl, fillOp: 0.14, ghost: false }),
    ...pen('M214 158h24', { w: 0.9, op: 0.5, ghost: false }),
  ],
};

/** The marks for an account's object in one tone. */
export function accountArtMarks(art: AccountArt, t: CardTone): Mark[] {
  if (art.kind === 'card') return drawingMarks(art.drawing, art.portrait, t);
  return MOTIFS[art.kind](penFor(t), t);
}

/**
 * The part of the box a thumbnail shows: the picture, without the text side.
 * Square, so a list row's 36dp tile lines up with every other row's.
 */
export function accountThumbViewBox(art: Pick<AccountArt, 'kind' | 'portrait'>) {
  if (art.kind === 'card') return art.portrait ? '20 70 176 176' : '166 24 176 176';
  return '186 52 152 152';
}

/** What each object is, for screen readers and the type picker. */
export const ACCOUNT_ART_NAMES: Record<AccountArtKind, string> = {
  bank: 'Bank account',
  debit: 'Debit card',
  upi: 'UPI',
  wallet: 'Wallet',
  cash: 'Cash',
  card: 'Credit card',
  paylater: 'Pay later',
  other: 'Other account',
};

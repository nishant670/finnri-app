import { accountSketchLines, artForAccount } from '@/lib/account-display';
import type { Account } from '@/lib/accounts';
import {
  CARD_TONES,
  DEFAULT_ACCOUNT_LOOK,
  accountArtFrom,
  accountArtKind,
  accountArtMarks,
  accountLook,
  cardArtFor,
  cardTone,
  encodeLook,
  parseLook,
  type AccountArtKind,
} from '@/lib/card-art';
import { ThemeMoods, type ThemeMoodId } from '@/constants/theme';

const account = (over: Partial<Account>): Account =>
  ({ id: 1, type: 'bank', name: 'ICICI Bank', color: '', is_default: false, ...over }) as Account;

describe('account art kinds', () => {
  it('draws each type as its own object', () => {
    expect(accountArtKind({ type: 'bank' })).toBe('bank');
    expect(accountArtKind({ type: 'debit_card' })).toBe('debit');
    expect(accountArtKind({ type: 'upi' })).toBe('upi');
    expect(accountArtKind({ type: 'wallet' })).toBe('wallet');
    expect(accountArtKind({ type: 'cash' })).toBe('cash');
    expect(accountArtKind({ type: 'credit_card' })).toBe('card');
    expect(accountArtKind({ type: 'credit_card', credit_kind: 'pay_later' })).toBe('paylater');
    expect(accountArtKind({ type: 'other' })).toBe('other');
    expect(accountArtKind({ type: 'something-new' as never })).toBe('other');
  });

  it('has a drawing for every object, in every tone of every mood, light and dark', () => {
    const kinds: AccountArtKind[] = ['bank', 'debit', 'upi', 'wallet', 'cash', 'paylater', 'other'];
    for (const mood of Object.keys(ThemeMoods) as ThemeMoodId[]) {
      for (const mode of ['light', 'dark'] as const) {
        for (const tone of CARD_TONES) {
          const t = cardTone(mood, mode, tone);
          for (const kind of kinds) {
            const marks = accountArtMarks({ kind, tone, portrait: false }, t);
            expect(marks.length).toBeGreaterThan(2);
            // Colours come from the tone, never a raw hex of the drawing's own.
            const colours = new Set<string>();
            const walk = (list: typeof marks) =>
              list.forEach((mark) => {
                if (mark.k === 'group') walk(mark.marks);
                else if (mark.k === 'path') {
                  colours.add(mark.stroke);
                  if (mark.fill) colours.add(mark.fill);
                }
              });
            walk(marks);
            for (const colour of colours) expect([t.line, t.hl]).toContain(colour);
          }
        }
      }
    }
  });

  it('draws a plain card for a credit card with no art yet', () => {
    const art = accountArtFrom({ type: 'credit_card', credit_kind: '', color: '' });
    expect(art).toEqual({ kind: 'card', tone: 'deep', drawing: 'hairlines', portrait: false });
    expect(accountArtMarks(art, cardTone('finnri', 'light', 'deep')).length).toBeGreaterThan(0);
  });
});

describe('the Look, stored in the colour field', () => {
  it('round-trips a picked look', () => {
    for (const tone of CARD_TONES) expect(parseLook(encodeLook(tone))).toBe(tone);
    expect(parseLook(' LOOK:Pale ')).toBe('pale');
  });

  it('reads old colours, blanks and nonsense as no look', () => {
    expect(parseLook('#54A0FF')).toBeNull();
    expect(parseLook('')).toBeNull();
    expect(parseLook(undefined)).toBeNull();
    expect(parseLook('look:neon')).toBeNull();
    expect(parseLook('tint')).toBeNull();
  });

  it("maps an old colour to the type's own look", () => {
    expect(accountLook({ type: 'bank', color: '#54A0FF' })).toBe(DEFAULT_ACCOUNT_LOOK.bank);
    expect(accountLook({ type: 'debit_card', color: '#00A8FF' })).toBe('pale');
    expect(accountLook({ type: 'upi', color: '' })).toBe('deep');
    expect(accountLook({ type: 'wallet', color: 'look:pale' })).toBe('pale');
  });

  it('lets a picked look recolour a credit card, product or not', () => {
    const product = { tone: 'solid', drawing: 'globe', orientation: 'landscape' } as Account['card_product'];
    expect(cardArtFor({ id: 3, card_product: product, color: '#8257E5' }).tone).toBe('solid');
    expect(cardArtFor({ id: 3, card_product: product, color: 'look:pale' }).tone).toBe('pale');
    expect(cardArtFor({ id: 3, card_product: null, color: 'look:tint' })).toEqual(
      expect.objectContaining({ tone: 'tint' })
    );
    // A product tone this build does not know keeps the product's drawing, in Deep.
    const unknownTone = { tone: 'neon', drawing: 'globe', orientation: 'landscape' } as unknown as Account['card_product'];
    expect(cardArtFor({ id: 3, card_product: unknownTone, color: '' })).toEqual({ tone: 'deep', drawing: 'globe', portrait: false });
    expect(cardArtFor({ id: 3, card_product: unknownTone, color: 'look:tint' }).tone).toBe('tint');
    // Unchanged for a card whose colour is an old hex.
    expect(cardArtFor({ id: 3, card_product: null, color: '#8257E5' })).toEqual(cardArtFor({ id: 3, card_product: null }));
  });

  it('gives an account its object in its look', () => {
    expect(artForAccount(account({ type: 'cash', color: 'look:solid' }))).toEqual({
      kind: 'cash',
      tone: 'solid',
      portrait: false,
    });
    expect(artForAccount(account({ type: 'credit_card', credit_kind: 'pay_later' })).kind).toBe('paylater');
  });
});

describe('the words on an account object', () => {
  const bank = account({ id: 10, type: 'bank', name: 'ICICI Bank', last4: '8992', linked_account_id: null });
  const debit = account({ id: 11, type: 'debit_card', name: 'ICICI Debit', last4: '1136', linked_account_id: 10 });
  const upi = account({ id: 12, type: 'upi', name: 'GPay', upi_handle: 'me@icici', linked_account_id: 10 });

  it('names the ways that pay from a bank account on its foot', () => {
    const lines = accountSketchLines(bank, [bank, debit, upi], { withFigure: false });
    expect(lines).toEqual(
      expect.objectContaining({ name: 'ICICI Bank', kind: 'Bank account', idLine: '•• 8992', foot: 'Debit ••1136 · UPI' })
    );
    expect(lines.figure).toBeNull();
  });

  it('keeps a bank with many ways to pay to two on its foot line', () => {
    const more = [3, 4, 5].map((id) => account({ id: 20 + id, type: 'debit_card', name: `Card ${id}`, last4: `000${id}`, linked_account_id: 10 }));
    expect(accountSketchLines(bank, [bank, debit, upi, ...more]).foot).toBe('Debit ••1136 · UPI · +3');
  });

  it('says what a linked card pays from', () => {
    expect(accountSketchLines(debit, [bank, debit, upi]).foot).toBe('Pays from ICICI Bank ••8992');
    expect(accountSketchLines(upi, [bank, debit, upi]).idLine).toBe('me@icici');
  });

  it('carries the figure the account leads with', () => {
    const lines = accountSketchLines(
      account({ type: 'wallet', name: 'Pluxee', summary: { running_balance: 33184 } as Account['summary'] }),
      []
    );
    expect(lines.figure).toEqual({ amount: '₹33,184', sub: 'Balance' });
  });
});

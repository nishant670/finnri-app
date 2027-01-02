/**
 * The app's colours, type, spacing, shadows and motion, in one place.
 * Screens read roles from here (through `useThemeTokens`), never a hex.
 */

import { Platform } from 'react-native';

/**
 * Direction A, "Warm layers" — the visual refresh the owner chose on
 * 19 Dec 2026. Every value below is read off the drawings
 * (`docs/visual-refresh/boards/src/dir_a.py`, `a_kit.py`); none is invented
 * here. A mood is one accent on a warm or cool ground, with:
 *
 *  - a tinted **block** behind the top of a screen and the head of a sheet,
 *  - **raised** cards in white (a step lighter than the ground in dark) that
 *    sit on soft, mood-tinted shadows instead of hairline borders,
 *  - **sunk** wells for fields, tracks and tiles inside a card,
 *  - a **soft** accent tint for anything chosen, and the accent as words in
 *    `accentInk`, which is dark enough to read (4.5:1) where the fill is not.
 */
type MoodSide = {
  /** The fill of the one primary action, and the mic. */
  accent: string;
  /** Ink for words and icons drawn on an accent fill. */
  onAccent: string;
  /** The page itself ("ground"). */
  background: string;
  /** Ink. */
  text: string;
  /** The tinted block behind the top of a screen. */
  block: string;
  /** A well: a field, a segment track, a stat tile inside a card. */
  sunk: string;
  /** Hairlines between rows ("line"). */
  border: string;
  /** The soft accent tint ("soft"): a chosen chip, a quiet button, the open tab. */
  secondary: string;
  /** The pen line drawn on the block, and a sheet's handle. */
  art: string;
  /** The accent as words and small icons. */
  accentInk: string;
  /** Chart bars. */
  bar: string;
  /** Cards, tiles, round buttons and the bottom bar ("raised"). */
  card: string;
  /** The ring round the mic; the open tab's pill in dark. */
  halo: string;
  /** What this mood's soft shadows are tinted with, as `r, g, b`. */
  shadow: string;
  /**
   * The second colour beside the accent (the "On EMI" ring): violet, or teal
   * in Sky and Plum, whose accents are already blue and purple (Round 27).
   */
  second: string;
};

type MoodPalette = {
  id: string;
  label: string;
  message: string;
  /** The swatch App mood shows for this mood: its light block. */
  preview: string;
  /**
   * The light mode's accent and its ink, kept at the top for the places that
   * name a mood without a mode (the mood picker, the card art). A screen reads
   * `colors.accent` / `colors.onAccent`, which follow the mode: Sky and Plum
   * take a lighter accent in dark (Round 26, option 2).
   */
  accent: string;
  onAccent: string;
  light: MoodSide;
  dark: MoodSide;
};

const VIOLET = { light: '#5E35B1', dark: '#B9A2FF' } as const;
const TEAL = { light: '#12796F', dark: '#5FD0C3' } as const;

export const ThemeMoods = {
  finnri: {
    id: 'finnri',
    label: 'Finnri',
    message: 'The current Finnri look stays as your default.',
    preview: '#FFD9CB',
    accent: '#FF8865',
    onAccent: '#2D2D2D',
    light: {
      accent: '#FF8865',
      onAccent: '#2D2D2D',
      background: '#F6EDE8',
      text: '#2D2D2D',
      block: '#FFD9CB',
      sunk: '#EFE2DB',
      border: '#EBDDD6',
      secondary: '#FFE6DC',
      art: '#F2B29B',
      accentInk: '#B8431F',
      bar: '#F0693F',
      card: '#FFFFFF',
      halo: 'rgba(255, 136, 101, 0.24)',
      shadow: '140, 62, 30',
      second: VIOLET.light,
    },
    dark: {
      accent: '#FF8865',
      onAccent: '#2D2D2D',
      background: '#1A1513',
      text: '#FFF5F0',
      block: '#3B2319',
      sunk: '#231C19',
      border: '#3C312C',
      secondary: '#3B2319',
      art: '#5E3828',
      accentInk: '#FFA98C',
      bar: '#FF8865',
      card: '#2B2320',
      halo: 'rgba(255, 136, 101, 0.26)',
      shadow: '0, 0, 0',
      second: VIOLET.dark,
    },
  },
  mint: {
    id: 'mint',
    label: 'Mint',
    message: 'Fresh green accents for a quieter money dashboard.',
    preview: '#C9EEDD',
    accent: '#17A978',
    onAccent: '#182C24',
    light: {
      accent: '#17A978',
      onAccent: '#182C24',
      background: '#EDF5F0',
      text: '#182C24',
      block: '#C9EEDD',
      sunk: '#DDEBE3',
      border: '#D3E4DA',
      secondary: '#DCF3E8',
      art: '#9AD6BA',
      accentInk: '#0C7A55',
      bar: '#17A978',
      card: '#FFFFFF',
      halo: 'rgba(23, 169, 120, 0.24)',
      shadow: '20, 90, 60',
      second: VIOLET.light,
    },
    dark: {
      accent: '#17A978',
      onAccent: '#182C24',
      background: '#101A16',
      text: '#F1FFF8',
      block: '#173A2D',
      sunk: '#17221E',
      border: '#2A3D35',
      secondary: '#173A2D',
      art: '#27604A',
      accentInk: '#6FE0B5',
      bar: '#2DBB8A',
      card: '#1B2924',
      halo: 'rgba(23, 169, 120, 0.30)',
      shadow: '0, 0, 0',
      second: VIOLET.dark,
    },
  },
  sky: {
    id: 'sky',
    label: 'Sky',
    message: 'Cool blue surfaces for a crisp planning feel.',
    preview: '#CFE3FA',
    accent: '#1F6FD6',
    onAccent: '#FFFFFF',
    light: {
      accent: '#1F6FD6',
      onAccent: '#FFFFFF',
      background: '#EDF2F8',
      text: '#172437',
      block: '#CFE3FA',
      sunk: '#DEE7F1',
      border: '#D3DEEA',
      secondary: '#DFECFB',
      art: '#A3C8F2',
      accentInk: '#1A5BB0',
      bar: '#1F6FD6',
      card: '#FFFFFF',
      halo: 'rgba(31, 111, 214, 0.22)',
      shadow: '30, 70, 130',
      second: TEAL.light,
    },
    dark: {
      accent: '#5D9CED',
      onAccent: '#172437',
      background: '#10171F',
      text: '#F2F8FF',
      block: '#1A3357',
      sunk: '#18212B',
      border: '#2B3A4D',
      secondary: '#1A3357',
      art: '#2C5490',
      accentInk: '#8FC0FF',
      bar: '#5D9CED',
      card: '#1B2632',
      halo: 'rgba(31, 111, 214, 0.36)',
      shadow: '0, 0, 0',
      second: TEAL.dark,
    },
  },
  plum: {
    id: 'plum',
    label: 'Plum',
    message: 'Warmer contrast with richer highlight moments.',
    preview: '#E6D3F6',
    accent: '#8B3FD9',
    onAccent: '#FFFFFF',
    light: {
      accent: '#8B3FD9',
      onAccent: '#FFFFFF',
      background: '#F4EEF7',
      text: '#2E2134',
      block: '#E6D3F6',
      sunk: '#E8DFEE',
      border: '#DFD4E7',
      secondary: '#EEE0F8',
      art: '#C7A6E8',
      accentInk: '#7431BE',
      bar: '#8B3FD9',
      card: '#FFFFFF',
      halo: 'rgba(139, 63, 217, 0.22)',
      shadow: '90, 50, 130',
      second: TEAL.light,
    },
    dark: {
      accent: '#B47FEB',
      onAccent: '#2E2134',
      background: '#1B1520',
      text: '#FFF6FF',
      block: '#3A2548',
      sunk: '#241B2A',
      border: '#3F3049',
      secondary: '#3A2548',
      art: '#5C3D72',
      accentInk: '#CFA9F7',
      bar: '#B47FEB',
      card: '#2B2132',
      halo: 'rgba(139, 63, 217, 0.34)',
      shadow: '0, 0, 0',
      second: TEAL.dark,
    },
  },
} as const satisfies Record<string, MoodPalette>;

/**
 * What every mood shares in a mode: the money colours, the notices and the few
 * fixed marks. Flat across moods because they carry meaning, not mood.
 */
const SHARED = {
  light: {
    positive: '#0F6B4B',
    positiveSurface: '#DDF1E8',
    negative: '#B02A40',
    negativeSurface: '#FCE7E4',
    warning: '#8A5300',
    warningSurface: '#FFF0D2',
    /** The red dot on the bell. */
    badge: '#C43D52',
    violet: VIOLET.light,
    /** A pale outline: the dashed "New" tile, an unfilled ring. */
    faint: '#D9CBC4',
    /** Dark draws a hairline round raised things instead of a shadow; light has none. */
    edge: 'transparent',
    scrim: 'rgba(45, 45, 45, 0.46)',
    scrimStop: 'rgba(70, 10, 10, 0.66)',
  },
  dark: {
    positive: '#6EE7B7',
    positiveSurface: '#17362B',
    negative: '#FB7185',
    negativeSurface: '#3A1D1A',
    warning: '#FCD34D',
    warningSurface: '#3A2C1C',
    /**
     * The light mode's red on purpose: the drawn dark red (#E5484D) carries
     * the white "1" at 3.9:1, and the design check asked the build for this
     * one (5.1:1).
     */
    badge: '#C43D52',
    violet: VIOLET.dark,
    faint: '#5A4C46',
    edge: 'rgba(255, 255, 255, 0.06)',
    scrim: 'rgba(0, 0, 0, 0.62)',
    scrimStop: 'rgba(36, 4, 4, 0.76)',
  },
} as const;

export type ThemeMoodId = keyof typeof ThemeMoods;
export type IconStyle = 'whimsical' | 'minimal';

/**
 * Light, Dark, or Match phone (P39). `'system'` is the default so the very
 * first screen — onboarding, before anyone could have found App mood — already
 * follows the phone's dark-mode setting.
 */
export type AppearanceMode = 'light' | 'dark' | 'system';

export type AppMoodSettings = {
  themeColor: ThemeMoodId;
  appearance: AppearanceMode;
  iconStyle: IconStyle;
};

export const DefaultAppMood: AppMoodSettings = {
  themeColor: 'finnri',
  appearance: 'system',
  iconStyle: 'whimsical',
};

/**
 * Secondary text, as an alpha over the mood's own ink rather than a grey.
 *
 * Screens had been reaching for `text-black/55 dark:text-white/55`, or a
 * literal `rgba(120,120,120,…)`, for the line under a row's title. That is two
 * problems in one: the mood's text colour is not black — Mint's is `#182C24`,
 * Sky's `#172437` — so the caption drifted off-hue from the title directly
 * above it, and the opacity was chosen per call site, which is how the split
 * feature alone ended up carrying six different values for one rank of text.
 *
 * Two ranks is the whole vocabulary. `muted` is the caption band. It was `99`
 * (60%), which put a caption on a white card at 3.9:1; the palette update of
 * 11 Oct 2026 raised it to `BF` (75%, 6.1:1). `mutedStrong` is for text that
 * is secondary but still read as prose — an empty state's explanation, a
 * sheet's opening line — and was already `BF`, so the two ranks now draw the
 * same. Both names stay so the call sites keep saying which rank they mean.
 *
 * They stay alpha rather than pre-blended so they composite correctly over a
 * card, the screen background, or a tinted surface — which is exactly what the
 * `text-black/55` they replace was doing.
 */
const MUTED_ALPHA = 'BF';
const MUTED_STRONG_ALPHA = 'BF';

/**
 * `from` moved `amount` of the way toward `to`, as an opaque `#RRGGBB`.
 *
 * For the few roles the redesign boards draw as "one step past" an existing
 * one — a button outline a shade stronger than a card's border, an icon a
 * shade lighter than its tile's hue in dark mode. Deriving them keeps Mint, Sky
 * and Plum in step without a hand-picked value per mood. Both inputs must be
 * six-digit hex; any alpha suffix is ignored.
 */
export function mixHex(from: string, to: string, amount: number): string {
  const channel = (hex: string, index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const mixed = [0, 1, 2].map((index) => {
    const start = channel(from, index);
    const value = Math.round(start + (channel(to, index) - start) * amount);
    return value.toString(16).padStart(2, '0');
  });
  return `#${mixed.join('').toUpperCase()}`;
}

/** A six-digit hex colour with an alpha, `0`–`1`, appended as two hex digits. */
export function withAlpha(hex: string, alpha: number): string {
  const byte = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return `${hex.slice(0, 7)}${byte.toString(16).padStart(2, '0').toUpperCase()}`;
}

/** WCAG relative luminance of a six-digit hex colour; any alpha suffix is ignored. */
function relativeLuminance(hex: string): number {
  const [red, green, blue] = [0, 1, 2].map((index) => {
    const channel = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio between two six-digit hex colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** What WCAG 2.2 AA asks of body text against its surface. */
export const TEXT_MIN_CONTRAST = 4.5;

/**
 * The accent as ink, where it can be read.
 *
 * The accent is a fill colour first. As words it is 2.2:1 on Finnri's light
 * background and 2.9:1 on Plum's dark card (audit A11Y-1), which is why the
 * palette update of 11 Oct 2026 ruled that "accent is never text on a light
 * surface; links use the text colour, bolder". This applies that rule by
 * measuring instead of by mode, because Sky and Plum fail in dark, not light:
 * the accent is kept wherever it reaches 4.5:1 on every surface it may sit on,
 * and `fallback` (the surface's own ink) is used where it does not.
 */
export function accentTextOn(surfaces: string | string[], accent: string, fallback: string): string {
  const all = Array.isArray(surfaces) ? surfaces : [surfaces];
  return all.every((surface) => contrastRatio(accent, surface) >= TEXT_MIN_CONTRAST) ? accent : fallback;
}

/**
 * How far an outlined button's border sits past `border`, toward the text.
 */
const BORDER_STRONG_MIX = 0.07;

/** A button outline on the amber notice: the notice, a quarter of the way to its ink. */
const WARNING_OUTLINE_MIX = 0.25;

function createSide(mood: MoodPalette, mode: 'light' | 'dark') {
  const side = mood[mode];
  const shared = SHARED[mode];
  return {
    text: side.text,
    muted: `${side.text}${MUTED_ALPHA}`,
    mutedStrong: `${side.text}${MUTED_STRONG_ALPHA}`,
    /** Something switched off: the ink at 42%. */
    off: withAlpha(side.text, 0.42),
    background: side.background,
    tint: side.accent,
    accent: side.accent,
    /** The soft accent tint. `soft` is the same colour under the drawings' name. */
    secondary: side.secondary,
    soft: side.secondary,
    /** Cards, tiles and round buttons: the drawings' "raised". */
    card: side.card,
    icon: side.text,
    /** Hairlines between rows: the drawings' "line". */
    border: side.border,
    block: side.block,
    sunk: side.sunk,
    art: side.art,
    /** The accent as words and small icons. */
    accentInk: side.accentInk,
    /** Chart bars. */
    bar: side.bar,
    halo: side.halo,
    /** The second colour beside the accent: the "On EMI" ring. */
    second: side.second,
    positive: shared.positive,
    positiveSurface: shared.positiveSurface,
    negative: shared.negative,
    negativeSurface: shared.negativeSurface,
    /**
     * A quiet third hue for "about the same" and "settled": the muted ink,
     * blended onto the ground so it can be used where an alpha cannot.
     */
    neutral: mixHex(side.background, side.text, 0.75),
    warning: shared.warning,
    warningSurface: shared.warningSurface,
    /** Notices are flat tints in direction A: the hairline is the fill. */
    warningBorder: shared.warningSurface,
    warningOutline: mixHex(shared.warningSurface, shared.warning, WARNING_OUTLINE_MIX),
    badge: shared.badge,
    violet: shared.violet,
    faint: shared.faint,
    edge: shared.edge,
    scrim: shared.scrim,
    scrimStop: shared.scrimStop,
    /** The toast is the ink itself, with the card's colour as its words. */
    toast: side.text,
    onToast: side.card,
    /**
     * A chosen chip, tile or row: the soft tint, label in bold. The drawings
     * add a tick and no ring; `selectedBorder` is the pen-line tint so a
     * screen that still draws a ring stays in the mood.
     */
    selectedFill: side.secondary,
    selectedBorder: side.art,
    onAccent: side.onAccent,
    /**
     * Accent-coloured words on a card, the ground or a soft tile: "See all",
     * "Remind". Use this, never `accent`, for text; a label *on* an accent
     * fill is `onAccent`.
     */
    accentText: side.accentInk,
    accentTextOnSecondary: side.accentInk,
    /**
     * White on the light mode's deep red. In dark the red is a pale rose,
     * picked to be read and not filled with, so the ground inverts it back.
     */
    onNegative: mode === 'light' ? '#FFFFFF' : side.background,
    /** Outlined buttons. See `BORDER_STRONG_MIX`. */
    borderStrong: mixHex(side.border, side.text, BORDER_STRONG_MIX),
    /** The groove a segmented control's pill slides in: a sunk well. */
    track: side.sunk,
    /** The selected pill inside `track`: raised. */
    trackSelected: side.card,
    shadow: '#000000',
    tabIconDefault: `${side.text}${MUTED_ALPHA}`,
    tabIconSelected: side.accentInk,
    /** The Finnri mark keeps its own colours in every mood: coral F on charcoal. */
    logoTile: '#2D2D2D',
    logoMark: '#FF8865',
  };
}

function createColors(mood: MoodPalette) {
  return {
    light: createSide(mood, 'light'),
    dark: createSide(mood, 'dark'),
  };
}

type ThemeColors = ReturnType<typeof createColors>;

let runtimeAppMood: AppMoodSettings = DefaultAppMood;

export function setRuntimeAppMood(mood: Partial<AppMoodSettings>) {
  runtimeAppMood = { ...runtimeAppMood, ...mood };
}

export function getRuntimeAppMood() {
  return runtimeAppMood;
}

const defaultColors = createColors(ThemeMoods.finnri);

export const Colors = new Proxy(defaultColors, {
  get(target, prop: keyof ThemeColors) {
    if (prop === 'light' || prop === 'dark') {
      return getMoodColors(runtimeAppMood.themeColor)[prop];
    }

    return target[prop];
  },
}) as ThemeColors;

const outlineIconNames: Record<string, string> = {
  account: 'account-outline',
  'account-box': 'account-box-outline',
  bank: 'bank-outline',
  bell: 'bell-outline',
  cash: 'cash',
  'chart-bar': 'chart-bar',
  'check-circle': 'check-circle-outline',
  'credit-card': 'credit-card-outline',
  help: 'help-circle-outline',
  home: 'home-outline',
  information: 'information-outline',
  login: 'login',
  logout: 'logout',
  pencil: 'pencil-outline',
  'piggy-bank': 'piggy-bank-outline',
  robot: 'robot-outline',
  'shield-check': 'shield-check-outline',
  'star-four-points': 'star-four-points-outline',
  sync: 'sync',
  wallet: 'wallet-outline',
};

const filledIconNames: Record<string, string> = {
  'account-outline': 'account',
  'account-box-outline': 'account-box',
  'bank-outline': 'bank',
  'bell-outline': 'bell',
  'check-circle-outline': 'check-circle',
  'credit-card-outline': 'credit-card',
  'help-circle-outline': 'help-circle',
  'home-outline': 'home',
  'information-outline': 'information',
  'pencil-outline': 'pencil',
  'piggy-bank-outline': 'piggy-bank',
  'robot-outline': 'robot',
  'shield-check-outline': 'shield-check',
  'star-four-points-outline': 'star-four-points',
  'wallet-outline': 'wallet',
};

export function getMoodIconName(name: string, iconStyle: IconStyle, active = false) {
  if (iconStyle === 'minimal') {
    return outlineIconNames[name] ?? name;
  }

  return active ? (filledIconNames[name] ?? name) : name;
}

/**
 * Plus Jakarta Sans, bundled (`assets/fonts`, SIL OFL). It is registered
 * natively as one family with five weights (400–800) by the `expo-font`
 * plugin in `app.json`, so a style names the family and a `fontWeight` and
 * Android picks the file. There is no 900: the heaviest cut is 800.
 */
const FAMILY = 'Plus Jakarta Sans';

export const Fonts = Platform.select({
  ios: {
    sans: FAMILY,
    serif: 'Times New Roman',
    rounded: FAMILY,
    mono: 'SFMono-Regular',
    title: FAMILY,
    body: FAMILY,
  },
  default: {
    sans: FAMILY,
    serif: 'serif',
    rounded: FAMILY,
    mono: 'monospace',
    title: FAMILY,
    body: FAMILY,
  },
  web: {
    sans: "'Plus Jakarta Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "'Plus Jakarta Sans', serif",
    rounded: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'SFMono-Regular', 'Menlo', 'Consolas', 'Liberation Mono', 'Courier New', monospace",
    title: "'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
  },
});

export const Typography = {
  /** A tab's own title: "Money", "Splits". */
  tabTitle: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontFamily: Fonts.title,
  },
  /** The centred title of an inner screen. */
  headerTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  screenTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: Fonts.title,
  },
  /** A row's name. */
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    fontFamily: Fonts.title,
  },
  /** The line under a row's name. */
  rowSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    fontFamily: Fonts.body,
  },
  /**
   * No weight of its own, like `caption`: a preset's weight would beat a
   * `font-bold` class (the style prop outranks `className`), and these two
   * are the ones screens re-weight by class.
   */
  body: {
    fontSize: 14,
    lineHeight: 21,
    fontFamily: Fonts.body,
  },
  bodyStrong: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '700',
    fontFamily: Fonts.title,
  },
  /** A label over a field, a hero's caption, a day heading. */
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    fontFamily: Fonts.body,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.body,
  },
  captionStrong: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: Fonts.title,
  },
  micro: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  amountHero: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    fontFamily: Fonts.title,
  },
  /** The one big number at the top of a tab. */
  heroAmount: {
    fontSize: 46,
    lineHeight: 52,
    fontWeight: '800',
    letterSpacing: -1.4,
    fontFamily: Fonts.title,
  },
} as const;

/**
 * The ratio every preset above is drawn at, and the one a size override is
 * given when it does not bring a line height of its own.
 *
 * A `lineHeight` smaller than the glyphs need does not overflow — it *clips*,
 * at the bottom of the line box, which on a money screen is not cosmetic:
 * digits have no descenders but the grouping comma does, so `₹40,486` loses
 * the comma's tail and reads as `₹40.486`. Plus Jakarta Sans draws its digits
 * and the comma's tail inside 1.0x of the font size, so the drawings' display
 * sizes (46/52, 26/32) are safe; 1.3 is what a size with no line height of
 * its own is given.
 */
export const LineHeightRatio = 1.3;

/** The line height a given font size wants, absent an explicit one. */
export function derivedLineHeight(fontSize: number): number {
  return Math.round(fontSize * LineHeightRatio);
}

export const Spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const Radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 28,
  round: 999,
} as const;

/**
 * Soft shadows, as the drawings give them (`sh1`, `sh2`, `shBtn`, `shCard`).
 *
 * In light a raised thing sits on a shadow tinted with its mood; in dark it
 * sits on nothing and wears a hairline (`colors.edge`) instead, so most of
 * these are empty there. They are plain `boxShadow` strings: no blur view, no
 * image, and only on the few things the drawings lift (a card, a round
 * button, the bottom bar), never on each row of a list.
 */
export type ShadowStyle = { boxShadow?: string };

const NO_SHADOW: ShadowStyle = {};
/** Drawn the same in light and dark: the knob is always the lightest thing on its track. */
const KNOB_SHADOW: ShadowStyle = { boxShadow: '0 1px 3px rgba(0, 0, 0, 0.28)' };

function hexToRgb(hex: string): string {
  return [0, 1, 2].map((index) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)).join(', ');
}

export function getShadows(mode: 'light' | 'dark', themeColor: ThemeMoodId = DefaultAppMood.themeColor) {
  const mood = ThemeMoods[themeColor] ?? ThemeMoods[DefaultAppMood.themeColor];
  if (mode === 'dark') {
    const lifted: ShadowStyle = { boxShadow: '0 10px 26px rgba(0, 0, 0, 0.35)' };
    return {
      none: NO_SHADOW,
      /** A card, a tile, a round button. */
      raised: NO_SHADOW,
      soft: NO_SHADOW,
      /** The capture card, the scrolled capture bar, a dialog. */
      lifted,
      /** The primary button and the mic. */
      button: NO_SHADOW,
      accent: NO_SHADOW,
      /** A drawn bank card. */
      cardArt: { boxShadow: '0 16px 30px rgba(0, 0, 0, 0.45)' } as ShadowStyle,
      sheet: { boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.5)' } as ShadowStyle,
      /** The floating bottom bar. */
      bar: { boxShadow: '0 12px 28px rgba(0, 0, 0, 0.5)' } as ShadowStyle,
      /** The knob of a switch. */
      knob: KNOB_SHADOW,
    };
  }
  const tint = mood.light.shadow;
  const raised: ShadowStyle = { boxShadow: `0 4px 14px rgba(${tint}, 0.09), 0 1px 2px rgba(${tint}, 0.07)` };
  const lifted: ShadowStyle = { boxShadow: `0 10px 26px rgba(${tint}, 0.14), 0 2px 4px rgba(${tint}, 0.08)` };
  const button: ShadowStyle = { boxShadow: `0 8px 18px rgba(${hexToRgb(mood.light.accent)}, 0.34)` };
  return {
    none: NO_SHADOW,
    raised,
    soft: raised,
    lifted,
    button,
    accent: button,
    cardArt: { boxShadow: `0 16px 30px rgba(${tint}, 0.3)` } as ShadowStyle,
    sheet: { boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.16)' } as ShadowStyle,
    bar: lifted,
    knob: KNOB_SHADOW,
  };
}

/** The light Finnri set, for the rare reader with no mood to hand. */
export const Shadows = getShadows('light', 'finnri');

/**
 * Category tiles (a 40 round tile with a 20 icon), as the drawings tint them:
 * the tile's fill, then the icon's colour. Flat across moods.
 */
export const CategoryTints = {
  light: {
    food: ['#FFF1CF', '#A05E00'],
    shop: ['#E1F0FC', '#1F6FB5'],
    bills: ['#DDF1EF', '#12796F'],
    move: ['#ECE5F7', '#5E35B1'],
    fuel: ['#FFEBD6', '#A85200'],
    fun: ['#FCE7E4', '#B8362A'],
    tag: ['#EEF1F5', '#4B5B6E'],
    goal: ['#FFE6DC', '#B8431F'],
    card: ['#ECE7FA', '#5B3FD6'],
    users: ['#E1F0FC', '#1F6FB5'],
    clock: ['#EEF1F5', '#4B5B6E'],
  },
  dark: {
    food: ['#3A2E14', '#F5C15A'],
    shop: ['#152C40', '#7CC0F5'],
    bills: ['#12302D', '#5FD0C3'],
    move: ['#281F40', '#B9A2FF'],
    fuel: ['#3A2814', '#FFB067'],
    fun: ['#3A1D1A', '#FF9C8F'],
    tag: ['#262B31', '#B5C3D3'],
    goal: ['#3A2219', '#FFA98C'],
    card: ['#251F3D', '#B3A0FF'],
    users: ['#152C40', '#7CC0F5'],
    clock: ['#262B31', '#B5C3D3'],
  },
} as const;

export type CategoryTintName = keyof (typeof CategoryTints)['light'];

/**
 * Motion tokens — the shared timing vocabulary.
 *
 * Every animation in the app was tuned by hand and none of them matched: the
 * bottom sheet entered over 240ms, the save toast over 180ms, the mic ring over
 * 260ms, and nothing chose those numbers for a reason. These are the numbers to
 * choose from now. New animation reads a token; it does not invent a duration.
 *
 * Pure data on purpose — no Reanimated import, so this file stays usable from
 * legacy `Animated`, from Reanimated worklets, and from the CSS animation API,
 * all of which want the same curve in a different shape. `useMotion()` in
 * `hooks/use-motion.ts` is the Reanimated-flavoured reader, and the one that
 * applies the reduced-motion degrade.
 *
 * ## Why exits are derived rather than listed
 *
 * A leaving element is already gone as far as the user is concerned, so making
 * them wait out an entrance-length curve reads as lag. That rule is worth more
 * as structure than as a convention nobody remembers, so there is no
 * `duration.sheetExit` to get out of step — exit durations come from
 * `EXIT_RATIO` applied to the entry duration, and are therefore always faster.
 */
export const Motion = {
  duration: {
    /** Press states, chip selection, toggles. */
    instant: 120,
    /** Cards, list items, collapse/expand. */
    base: 220,
    /** Bottom sheets, modals, screen pushes. */
    sheet: 320,
    /**
     * The launch intro: the splash's coral drawing itself into the logo tile.
     * The one brand moment, so it gets longer than a sheet, and only once per
     * launch.
     */
    intro: 600,
  },
  ease: {
    /** Anything entering or moving. Cubic-bezier control points. */
    standard: [0.22, 1, 0.36, 1],
    /** Anything leaving. */
    exit: [0.4, 0, 1, 1],
    /**
     * The bottom bar's pill sliding to another tab: even in and out, no
     * overshoot (board R25-TabBar-Motion). It runs for `duration.sheet`.
     */
    glide: [0.4, 0, 0.2, 1],
  },
  spring: {
    /** Buttons, FAB, mic. */
    press: { damping: 18, stiffness: 260 },
  },
  stagger: {
    /**
     * Feed and list entrance. `step` per row; `max` rows carry a distinct
     * delay, and everything past that shares the last one — an 80-row feed
     * staggered honestly would still be arriving two seconds later.
     */
    list: { step: 28, max: 8 },
    /**
     * Fields settling into a form. Slower per item than a list because there
     * are far fewer of them and each is read rather than scanned, and capped
     * low for the same reason — a draft that takes half a second to assemble
     * has stopped being feedback and started being a wait.
     */
    fields: { step: 40, max: 6 },
    /** The launch intro's lines after the tile settles: tagline halves, then the wordmark. */
    intro: { step: 140, max: 3 },
  },
} as const;

/** An exit is this fraction of the matching entry. See the note on `Motion`. */
export const EXIT_RATIO = 0.75;

export type MotionDurationToken = keyof typeof Motion.duration;
export type MotionEaseToken = keyof typeof Motion.ease;
export type EaseCurve = readonly [number, number, number, number];

/** The same curve as a CSS timing function, for Reanimated's CSS animations. */
export function cubicBezier(curve: EaseCurve): string {
  return `cubic-bezier(${curve.join(',')})`;
}

export const Components = {
  screen: {
    horizontalPadding: Spacing.xxl,
    bottomPadding: 100,
  },
  card: {
    padding: Spacing.xl,
    radius: Radius.xl,
  },
  compactCard: {
    padding: Spacing.lg,
    radius: Radius.lg,
  },
  iconButton: {
    size: 40,
    radius: Radius.round,
  },
  textAction: {
    minHeight: 24,
    gap: Spacing.xs,
  },
} as const;

export type ThemeMode = keyof typeof Colors;
export type TypographyVariant = keyof typeof Typography;

export function resolveThemeMode(
  systemMode: ThemeMode | null | undefined,
  mood: Pick<AppMoodSettings, 'appearance'> = DefaultAppMood
): ThemeMode {
  if (mood.appearance === 'system') return systemMode ?? 'light';
  return mood.appearance;
}

export function getMoodColors(themeColor: ThemeMoodId = DefaultAppMood.themeColor) {
  return createColors(ThemeMoods[themeColor] ?? ThemeMoods[DefaultAppMood.themeColor]);
}

export function getThemeTokens(mode: ThemeMode, mood: AppMoodSettings = DefaultAppMood) {
  const colors = getMoodColors(mood.themeColor);
  const icon = {
    style: mood.iconStyle,
    containerRadius: mood.iconStyle === 'minimal' ? Radius.sm : Radius.round,
    activeContainerRadius: mood.iconStyle === 'minimal' ? Radius.md : Radius.xl,
    strokeBias: mood.iconStyle === 'minimal' ? 'outline' : 'filled',
  } as const;

  return {
    colors: colors[mode],
    typography: Typography,
    spacing: Spacing,
    radius: Radius,
    shadows: getShadows(mode, mood.themeColor),
    tints: CategoryTints[mode],
    motion: Motion,
    components: Components,
    mood,
    icon,
    mode,
  };
}

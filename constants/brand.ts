/**
 * The Finnri mark: an F built from the rupee sign. Its arms are the ₹'s two
 * bars and its stem bends into the ₹'s leg. Locked 27 Nov 2026.
 *
 * Generated from docs/brand/src/geometry.mjs (100 × 100 grid, placed as it sits
 * on the app icon tile). The brand colours are fixed: the mark never follows the
 * app mood, so the logo in the app matches the launcher icon.
 */
export const BRAND = {
  coral: '#FF8865',
  charcoal: '#2D2D2D',
} as const;

export const FINNRI_MARK_PATH =
  'M22.7 21A1.3 1.3 0 0 1 24 19.7L69 19.7A1.3 1.3 0 0 1 70.025 20.2L79.619 32.5A1.3 1.3 0 0 1 78.594 34.6L24 34.6A1.3 1.3 0 0 1 22.7 33.3ZM22.7 40.5A1.3 1.3 0 0 1 24 39.2L55 39.2A1.3 1.3 0 0 1 56.025 39.7L65.619 52A1.3 1.3 0 0 1 64.594 54.1L24 54.1A1.3 1.3 0 0 1 22.7 52.8ZM22.7 21A1.3 1.3 0 0 1 24 19.7L37.5 19.7A1.3 1.3 0 0 1 38.8 21L38.8 52.353L59.741 79.2A1.3 1.3 0 0 1 58.716 81.3L41.595 81.3A1.3 1.3 0 0 1 40.57 80.8L22.975 58.242A1.3 1.3 0 0 1 22.7 57.442Z';

/**
 * THE ratio (owner, 30 Nov 2026): wherever the mark sits on a tile, it is half
 * the tile's height, centred, with the rest as breathing room. The launcher
 * icon, the in-app mark, the widget and the website all use it; only favicons
 * of 48 px and below keep a larger mark so it still reads.
 */
export const FINNRI_TILE_MARK_RATIO = 0.5;

/** The mark's bounding box on its 100 × 100 grid. */
const MARK_BOX = { x: 22.7, y: 19.7, width: 56.919, height: 61.6 } as const;

/**
 * SVG transform that centres the mark on a 100 × 100 tile at `heightRatio` of
 * the tile's height.
 */
export const finnriMarkTransform = (heightRatio: number = FINNRI_TILE_MARK_RATIO) => {
  const scale = (100 * heightRatio) / MARK_BOX.height;
  const cx = MARK_BOX.x + MARK_BOX.width / 2;
  const cy = MARK_BOX.y + MARK_BOX.height / 2;
  return `translate(50 50) scale(${scale.toFixed(4)}) translate(${(-cx).toFixed(3)} ${(-cy).toFixed(3)})`;
};

/**
 * The app's logo tile (owner, 9 Dec 2026): a charcoal tile with the coral mark,
 * the same as the launcher icon, so the icon people tap, the splash and the
 * Home header are one picture. Coral tiles stay for the web and social.
 */
export const APP_TILE = { fill: BRAND.charcoal, ink: BRAND.coral } as const;

/**
 * The bare mark on the native splash is this tall in dp (`splash-icon.png`
 * draws it at 0.48 of its 200 dp image; docs/brand/src/build.mjs, SPLASH_F).
 * The splash is the launcher icon full-screen: this coral mark on charcoal.
 * The in-app intro starts from exactly this, so the hand-off is invisible.
 */
export const SPLASH_MARK_HEIGHT_DP = 96;

/**
 * The "finnri" wordmark: Mukta ExtraBold (SIL OFL 1.1), always lowercase and
 * always outlined, so it never depends on a font the phone may not have.
 * Baseline at y = 0. Generated from docs/brand/src/wordmark.json.
 */
export const FINNRI_WORDMARK_PATH =
  'M25.80-71.50L25.80-71.50Q29.70-71.50 33.35-70.50Q37-69.50 39.70-67.90L39.70-67.90L36.80-58.40Q35.20-59.20 33.55-59.75Q31.90-60.30 29.90-60.30L29.90-60.30Q26.70-60.30 25.15-58.50Q23.60-56.70 23.60-52.30L23.60-52.30L23.60-48L34.90-48L34.90-37.40L23.60-37.40L23.60 0L8.90 0L8.90-37.40L1.50-37.40L1.50-48L8.90-48L8.90-55.10Q8.90-63.20 13.60-67.35Q18.30-71.50 25.80-71.50ZM59.90 0L45.10 0L45.10-48L59.90-48L59.90 0ZM52.50-57.40L52.50-57.40Q48.70-57.40 46.70-59.55Q44.70-61.70 44.70-64.70L44.70-64.70Q44.70-67.70 46.75-69.85Q48.80-72 52.50-72L52.50-72Q56.20-72 58.25-69.90Q60.30-67.80 60.30-64.70L60.30-64.70Q60.30-61.60 58.30-59.50Q56.30-57.40 52.50-57.40ZM87.40-32.80L87.40 0L72.60 0L72.60-48L84.10-48L85.80-42Q89.00-45.30 93.00-47.20Q97.00-49.10 101.70-49.10L101.70-49.10Q109.80-49.10 114.10-44.70Q118.40-40.30 118.40-31.80L118.40-31.80L118.40 0L103.60 0L103.60-30.30Q103.60-33.80 101.95-35.85Q100.30-37.90 97.10-37.90L97.10-37.90Q94.70-37.90 92.05-36.50Q89.40-35.10 87.40-32.80L87.40-32.80ZM144.80-32.80L144.80 0L130.00 0L130.00-48L141.50-48L143.20-42Q146.40-45.30 150.40-47.20Q154.40-49.10 159.10-49.10L159.10-49.10Q167.20-49.10 171.50-44.70Q175.80-40.30 175.80-31.80L175.80-31.80L175.80 0L161.00 0L161.00-30.30Q161.00-33.80 159.35-35.85Q157.70-37.90 154.50-37.90L154.50-37.90Q152.10-37.90 149.45-36.50Q146.80-35.10 144.80-32.80L144.80-32.80ZM202.10 0L187.40 0L187.40-48L199.00-48L200.50-39.60Q201.40-41.40 202.70-43.15Q204.00-44.90 205.80-46.20Q207.60-47.50 209.95-48.30Q212.30-49.10 215.20-49.10L215.20-49.10Q217.40-49.10 219.25-48.55Q221.10-48 222.20-47.30L222.20-47.30L219.80-35.80Q218.70-36.40 217.00-36.90Q215.30-37.40 212.80-37.40L212.80-37.40Q208.20-37.40 205.15-34.40Q202.10-31.40 202.10-24L202.10-24L202.10 0ZM242.90 0L228.10 0L228.10-48L242.90-48L242.90 0ZM235.50-57.40L235.50-57.40Q231.70-57.40 229.70-59.55Q227.70-61.70 227.70-64.70L227.70-64.70Q227.70-67.70 229.75-69.85Q231.80-72 235.50-72L235.50-72Q239.20-72 241.25-69.90Q243.30-67.80 243.30-64.70L243.30-64.70Q243.30-61.60 241.30-59.50Q239.30-57.40 235.50-57.40Z';
export const FINNRI_WORDMARK_VIEWBOX = '0.5 -73 243.8 74';
/** Width over height of the wordmark's viewBox. */
export const FINNRI_WORDMARK_RATIO = 3.2946;

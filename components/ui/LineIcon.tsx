import Svg, { Path } from 'react-native-svg';

/**
 * The visual refresh's own icons: 24 × 24 stroke drawings with round caps and
 * joins, taken as they are from the boards (`docs/visual-refresh/boards/src`,
 * `icons.py` and `a_kit.py`). A shape marked `'fill'` is filled with the
 * icon's colour instead of stroked.
 */
type Fill = 'fill';
type Shape =
  | readonly ['p', string, Fill?]
  | readonly ['c', number, number, number, Fill?]
  | readonly ['r', number, number, number, number, number, Fill?];

const ICONS = {
  addfriend: [['c', 10, 8, 3.5], ['p', "M3.5 20a6.5 6.5 0 0 1 13 0"], ['p', "M19 8v6"], ['p', "M16 11h6"]],
  back: [['p', "m15 6-6 6 6 6"]],
  bag: [['p', "M5 8h14l-1 12H6Z"], ['p', "M9 8a3 3 0 0 1 6 0"]],
  bank: [['p', "M3 10 12 4l9 6"], ['p', "M5 10v8"], ['p', "M10 10v8"], ['p', "M14 10v8"], ['p', "M19 10v8"], ['p', "M3 20h18"]],
  bankcheck: [['p', "M3 10 12 4l9 6"], ['p', "M5 10v8"], ['p', "M10 10v8"], ['p', "M3 20h9"], ['p', "m15 17 2.5 2.5L22 15"]],
  bell: [['p', "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"], ['p', "M10.3 21a1.94 1.94 0 0 0 3.4 0"]],
  bill: [['p', "M6 3h12v18l-3-2-3 2-3-2-3 2Z"], ['p', "M9 8h6"], ['p', "M9 12h6"]],
  bksp: [['p', "M9 5h10.500A1.500 1.500 0 0 1 21 6.500v11a1.500 1.500 0 0 1-1.500 1.500H9l-6-7Z"], ['p', "m12 9.500 5 5"], ['p', "m17 9.500-5 5"]],
  bolt: [['p', "M13 2.500 4.500 13.500H11l-1 8 8.500-11H12Z"]],
  building: [['r', 5, 3.5, 14, 17, 2], ['p', "M9 8h1.500"], ['p', "M13.500 8H15"], ['p', "M9 12h1.500"], ['p', "M13.500 12H15"], ['p', "M10.500 20.500V17h3v3.500"]],
  bulb: [['p', "M9 17.500h6"], ['p', "M10 21h4"], ['p', "M12 3a6 6 0 0 0-3.500 10.900c.500.400 1 1.200 1 2.100h5c0-.900.500-1.700 1-2.100A6 6 0 0 0 12 3Z"]],
  cal: [['r', 3.5, 5, 17, 16, 3], ['p', "M8 3v4"], ['p', "M16 3v4"], ['p', "M3.5 10h17"]],
  calc: [['r', 4.5, 3, 15, 18, 2], ['p', "M8 7.5h8"], ['p', "M8 12h.01"], ['p', "M12 12h.01"], ['p', "M16 12h.01"], ['p', "M8 16h.01"], ['p', "M12 16h.01"], ['p', "M16 16h.01"]],
  camera: [['p', "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"], ['c', 12, 13, 3.5]],
  car: [['r', 5, 3.5, 14, 13, 2.5], ['p', "M5 11h14"], ['p', "M8 19.5v-3"], ['p', "M16 19.5v-3"], ['p', "M8.5 14h.01"], ['p', "M15.5 14h.01"]],
  cart: [['c', 9, 20, 1.5], ['c', 17, 20, 1.5], ['p', "M3 4h2l2.4 11h10.2L20 8H6.2"]],
  cash: [['r', 2.5, 6, 19, 12, 2.5], ['c', 12, 12, 2.8], ['p', "M6 9.500v5"], ['p', "M18 9.500v5"]],
  ccard: [['r', 2.5, 5, 19, 14, 2.5], ['p', "M2.5 10h19"], ['p', "M6 15h4"]],
  chat: [['p', "M4 5h16v11H9l-5 4Z"]],
  check: [['p', "m5 12.5 4.5 4.5L19 7.5"]],
  checkc: [['c', 12, 12, 9], ['p', "m8.500 12.300 2.500 2.500 4.500-5"]],
  chev: [['p', "m9 6 6 6-6 6"]],
  chevd: [['p', "m6 9 6 6 6-6"]],
  chevu: [['p', "m6 15 6-6 6 6"]],
  clip: [['p', "m20 11.500-8 8a5 5 0 0 1-7-7l8.500-8.500a3.300 3.300 0 0 1 4.700 4.700L9.800 17a1.700 1.700 0 0 1-2.400-2.400L15 7"]],
  clock: [['c', 12, 12, 9], ['p', "M12 7v5l3 2"]],
  copy: [['r', 9, 9, 11.5, 11.5, 2.5], ['p', "M5.500 15H5a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 5 3.500h8.500A1.500 1.500 0 0 1 15 5v.500"]],
  crown: [['p', "m3.500 7.500 3 9h11l3-9-5 4-3.500-6-3.500 6Z"], ['p', "M6.500 20h11"]],
  doc: [['p', "M14 3H6v18h12V7Z"], ['p', "M14 3v4h4"], ['p', "M9 12h6"], ['p', "M9 16h6"]],
  dots: [['c', 5, 12, 1.4, 'fill'], ['c', 12, 12, 1.4, 'fill'], ['c', 19, 12, 1.4, 'fill']],
  download: [['p', "M12 4v11"], ['p', "m8 11 4 4 4-4"], ['p', "M5 19h14"]],
  export: [['p', "M12 15V4"], ['p', "m8 8 4-4 4 4"], ['p', "M5 14v5h14v-5"]],
  eye: [['p', "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"], ['c', 12, 12, 2.8]],
  film: [['r', 3.5, 5, 17, 14, 2], ['p', "m10 9.5 5 2.5-5 2.5Z"]],
  filter: [['p', "M4 7h10"], ['p', "M18 7h2"], ['c', 16, 7, 2], ['p', "M4 17h2"], ['p', "M10 17h10"], ['c', 8, 17, 2]],
  finger: [['p', "M6.500 9.500a5.500 5.500 0 0 1 11 0v2"], ['p', "M9.500 20c-1-2-1.500-4-1.500-6.500V10"], ['p', "M12 9.500v4c0 2.500.500 4.500 1.500 6.500"], ['p', "M16 13.500c0 2 .300 3.500 1 5"], ['p', "M4.500 13c0 2 .300 3.500 1 5"]],
  flag: [['p', "M5 21V4"], ['p', "M5 5h12l-2 4 2 4H5"]],
  food: [['p', "M7 3v8"], ['p', "M4 3v5a3 3 0 0 0 6 0V3"], ['p', "M7 11v10"], ['p', "M17 3c-2 2-3 4-3 7h3v11"]],
  fuel: [['p', "M5 21V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v16"], ['p', "M4 21h11"], ['p', "M7 8h5v4H7Z"], ['p', "M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3"]],
  gear: [['c', 12, 12, 3], ['p', "M12 2.500v3"], ['p', "M12 18.500v3"], ['p', "M2.500 12h3"], ['p', "M18.500 12h3"], ['p', "m5.300 5.300 2.100 2.100"], ['p', "m16.600 16.600 2.100 2.100"], ['p', "m5.300 18.700 2.100-2.100"], ['p', "m16.600 7.400 2.100-2.100"]],
  gift: [['r', 3.5, 9, 17, 4, 1], ['p', "M5.5 13v7h13v-7"], ['p', "M12 9v11"], ['p', "M12 9S10.5 4 8 4.5 6.5 9 12 9Z"], ['p', "M12 9s1.500-5 4-4.500S17.500 9 12 9Z"]],
  globe: [['c', 12, 12, 9], ['p', "M3 12h18"], ['p', "M12 3c2.500 2.500 3.800 5.500 3.800 9s-1.300 6.500-3.800 9c-2.500-2.500-3.800-5.500-3.800-9S9.500 5.500 12 3Z"]],
  grid: [['r', 3.5, 3.5, 7, 7, 2], ['r', 13.5, 3.5, 7, 7, 2], ['r', 3.5, 13.5, 7, 7, 2], ['r', 13.5, 13.5, 7, 7, 2]],
  heart: [['p', "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.500-7 10-7 10Z"]],
  help: [['c', 12, 12, 9], ['p', "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"], ['p', "M12 17h.01"]],
  history: [['p', "M4 12a8 8 0 1 0 2.5-5.8"], ['p', "M4 5v4h4"], ['p', "M12 8v4l3 2"]],
  home: [['p', "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"]],
  image: [['r', 3.5, 4, 17, 16, 3], ['c', 9, 9.5, 1.8], ['p', "m20.500 15-4-4L7 20"]],
  inbox: [['p', "M3 13h5.500l1.500 2.500h4l1.500-2.500H21"], ['p', "M5.500 5h13L21 13v5.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500V13Z"]],
  info: [['c', 12, 12, 9], ['p', "M12 11v6"], ['p', "M12 7.5h.01"]],
  key: [['c', 8, 15, 4.5], ['p', "m11.500 11.500 8-8"], ['p', "m16 7 3 3"]],
  keyboard: [['r', 2.5, 6, 19, 12, 2.5], ['p', "M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M6.5 13.5h.01M17 13.5h.01M9.5 13.5h5"]],
  link: [['p', "M10 14a4.500 4.500 0 0 0 6.400 0l3-3a4.500 4.500 0 0 0-6.400-6.400l-1 1"], ['p', "M14 10a4.500 4.500 0 0 0-6.400 0l-3 3a4.500 4.500 0 0 0 6.400 6.400l1-1"]],
  list: [['p', "M8.500 6.500H20"], ['p', "M8.500 12H20"], ['p', "M8.500 17.500H20"], ['p', "M4.500 6.500h.010"], ['p', "M4.500 12h.010"], ['p', "M4.500 17.500h.010"]],
  lock: [['r', 5, 11, 14, 10, 2.5], ['p', "M8 11V8a4 4 0 0 1 8 0v3"]],
  logout: [['p', "M10 4H5v16h5"], ['p', "m14 8 4 4-4 4"], ['p', "M18 12H9"]],
  mail: [['r', 3, 5, 18, 14, 2.5], ['p', "m3.500 7.500 8.500 6 8.500-6"]],
  mic: [['r', 9, 2, 6, 12, 3], ['p', "M19 10v1a7 7 0 0 1-14 0v-1"], ['p', "M12 18v4"]],
  minus: [['p', "M5 12h14"]],
  moon: [['p', "M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500Z"]],
  out: [['p', "M14 4h6v6"], ['p', "M20 4 10.500 13.500"], ['p', "M18 14v4.500a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 4 18.500v-11A1.500 1.500 0 0 1 5.500 6H10"]],
  party: [['p', "m4 20 4-11 7 7Z"], ['p', "M14 4c1 1 1 3 0 4"], ['p', "M18 8c1 0 2 .5 2.5 1.5"], ['p', "M17 3v1"], ['p', "M20 5h1"]],
  pct: [['p', "M18.500 5.500 5.500 18.500"], ['c', 7, 7, 2.5], ['c', 17, 17, 2.5]],
  pencil: [['p', "M4 20h4L19 9l-4-4L4 16Z"], ['p', "m13.5 6.5 4 4"]],
  phone: [['r', 6.5, 2.5, 11, 19, 2.5], ['p', "M11 18.500h2"]],
  pie: [['p', "M12 3a9 9 0 1 0 9 9h-9Z"], ['p', "M15 3.500A7.500 7.500 0 0 1 20.500 9H15Z"]],
  piggy: [['p', "M4 12a7 6 0 0 1 7-6h3a6 6 0 0 1 6 6c0 2-1 3.5-2.5 4.5V19h-3v-1.5h-4V19h-3v-2.5A6 6 0 0 1 4 12Z"], ['p', "M16 10.5h.01"], ['p', "M4 11H2.5"]],
  pin: [['p', "M12 21s6.500-5.800 6.500-11a6.500 6.500 0 0 0-13 0c0 5.200 6.500 11 6.500 11Z"], ['c', 12, 10, 2.3]],
  plane: [['p', "M21 3 10.5 13.5"], ['p', "M21 3l-6.5 18-4-7.5L3 9.5Z"]],
  play: [['p', "M7 4.500v15l12-7.500Z"]],
  plus: [['p', "M12 5v14"], ['p', "M5 12h14"]],
  refresh: [['p', "M20 12a8 8 0 0 1-14 5.300"], ['p', "M4 12a8 8 0 0 1 14-5.300"], ['p', "M18.500 3v4h-4"], ['p', "M5.500 21v-4h4"]],
  repeat: [['p', "m17 3 3.500 3.500L17 10"], ['p', "M3.500 11.500V10A3.500 3.500 0 0 1 7 6.500h13.500"], ['p', "m7 21-3.500-3.500L7 14"], ['p', "M20.500 12.500V14a3.500 3.500 0 0 1-3.500 3.500H3.500"]],
  rupee: [['p', "M7 4h10"], ['p', "M7 8.500h10"], ['p', "M7 4h3a4.500 4.500 0 0 1 0 9H7l7.500 7.500"]],
  search: [['c', 11, 11, 6.5], ['p', "m16 16 5 5"]],
  send: [['p', "M21 3 10.500 13.500"], ['p', "M21 3 14.500 21l-4-7.500L3 9.500Z"]],
  share: [['p', "M12 15V3.500"], ['p', "m8 7 4-4 4 4"], ['p', "M5 12v7.500h14V12"]],
  shield: [['p', "M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z"]],
  sms: [['p', "M4 5h16v11H9l-5 4Z"], ['p', "M8 9h8"], ['p', "M8 12h5"]],
  sort: [['p', "M7 5v14"], ['p', "m3.500 15.500 3.500 3.500 3.500-3.500"], ['p', "M17 19V5"], ['p', "m13.500 8.500 3.500-3.500 3.500 3.500"]],
  spark2: [['p', "M12 3v4"], ['p', "M12 17v4"], ['p', "M3 12h4"], ['p', "M17 12h4"], ['p', "m6 6 2.500 2.500"], ['p', "m15.500 15.500 2.500 2.500"], ['p', "m6 18 2.500-2.500"], ['p', "m15.500 8.500 2.500-2.500"]],
  sparkle: [['p', "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"], ['p', "M19 16v4"], ['p', "M17 18h4"]],
  star: [['p', "m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8Z"]],
  stopsign: [['p', "M8.300 3h7.400L21 8.300v7.400L15.700 21H8.300L3 15.700V8.300Z"], ['p', "M12 8v5"], ['p', "M12 16.500h.010"]],
  sun: [['c', 12, 12, 4], ['p', "M12 2.500v2"], ['p', "M12 19.500v2"], ['p', "m5.300 5.300 1.400 1.400"], ['p', "m17.300 17.300 1.400 1.400"], ['p', "M2.500 12h2"], ['p', "M19.500 12h2"], ['p', "m5.300 18.700 1.400-1.400"], ['p', "m17.300 6.700 1.400-1.400"]],
  swap: [['p', "M4 8h14"], ['p', "m15 5 3 3-3 3"], ['p', "M20 16H6"], ['p', "m9 13-3 3 3 3"]],
  tag: [['p', "M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z"], ['c', 8, 8, 1.5]],
  target: [['c', 12, 12, 8.5], ['c', 12, 12, 4], ['p', "M12 11.9h.01"]],
  thumb: [['p', "M7.500 10.500 11.500 3a2.500 2.500 0 0 1 2.500 2.500V9h4.800a1.800 1.800 0 0 1 1.800 2.100l-1.200 7a1.800 1.800 0 0 1-1.800 1.400H7.500Z"], ['p', "M7.500 10.500H4v9h3.500"]],
  tools: [['r', 3.5, 3.5, 7, 7, 1.5], ['r', 13.5, 3.5, 7, 7, 1.5], ['r', 3.5, 13.5, 7, 7, 1.5], ['p', "M17 14v6"], ['p', "M14 17h6"]],
  trash: [['p', "M4 7h16"], ['p', "M9 7V4.5h6V7"], ['p', "M6.5 7l1 13h9l1-13"], ['p', "M10 11v5"], ['p', "M14 11v5"]],
  trend: [['p', "M3 17l5-6 4 4 6-8 3 3"]],
  up: [['p', "M3 17l6-6 4 4 8-8"], ['p', "M15 7h6v6"]],
  user: [['c', 12, 12, 9.5], ['c', 12, 10, 3], ['p', "M6.2 18.4a7 7 0 0 1 11.6 0"]],
  users: [['c', 9, 8, 3.5], ['p', "M2.5 20a6.5 6.5 0 0 1 13 0"], ['p', "M16 4.6a3.5 3.5 0 0 1 0 6.8"], ['p', "M18 14.2A6.5 6.5 0 0 1 21.5 20"]],
  wallet: [['p', "M3 7a2 2 0 0 1 2-2h12v4"], ['p', "M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z"], ['p', "M16 14.5h.01"]],
  wand: [['p', "m4 20 11-11"], ['p', "m14 6 4 4"], ['p', "M18 3v2"], ['p', "M17 4h2"], ['p', "M20 8v2"], ['p', "M19 9h2"]],
  warn: [['p', "M12 4 2.800 19.500h18.400Z"], ['p', "M12 10v4.500"], ['p', "M12 17h.010"]],
  x: [['p', "M6 6l12 12"], ['p', "M18 6 6 18"]],
  xc: [['c', 12, 12, 9], ['p', "m9 9 6 6"], ['p', "m15 9-6 6"]],
} as const satisfies Record<string, readonly Shape[]>;

export type LineIconName = keyof typeof ICONS;

export const isLineIconName = (name: string): name is LineIconName => name in ICONS;

type LineIconProps = {
  name: LineIconName;
  /** The drawings use 20 in a row or a round button, 22 in the bottom bar. */
  size?: number;
  color: string;
  /** 1.8 unless the drawing says otherwise (1.9 on a tile, 2.1 for the open tab). */
  strokeWidth?: number;
};

/** One number at the front of path data, with whatever separates it from the last. */
const LEADING_NUMBER = /^[\s,]*[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i;

/**
 * Path data that can follow another path's in one `d`.
 *
 * A path that opens with a small `m` is placed from the page's corner only
 * while it is first; after another path the same letter means "from where the
 * last one stopped". So the opening move becomes a capital `M`, and the pairs
 * that rode on the small `m` as relative lines get their own `l`.
 */
export function joinablePath(d: string): string {
  if (d[0] !== 'm') return d;
  let rest = d.slice(1);
  const x = LEADING_NUMBER.exec(rest)?.[0] ?? '';
  rest = rest.slice(x.length);
  const y = LEADING_NUMBER.exec(rest)?.[0] ?? '';
  rest = rest.slice(y.length);
  return `M${x}${y}${/^[\s,]*[-+.\d]/.test(rest) ? 'l' : ''}${rest}`;
}

/** A circle as path data, clockwise from its left edge. */
const circlePath = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;

/** A rounded rectangle as path data, clockwise from the top edge. */
function rectPath(x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r === 0) return `M${x} ${y}h${width}v${height}h${-width}Z`;
  const across = width - 2 * r;
  const down = height - 2 * r;
  return (
    `M${x + r} ${y}h${across}a${r} ${r} 0 0 1 ${r} ${r}v${down}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${-across}a${r} ${r} 0 0 1 ${-r} ${-r}v${-down}a${r} ${r} 0 0 1 ${r} ${-r}Z`
  );
}

type IconPaths = { stroke: string; fill: string };

const PATHS: Partial<Record<LineIconName, IconPaths>> = {};

/**
 * An icon as two pieces of path data: everything stroked, and everything
 * filled.
 *
 * Each shape used to be its own element. On Android every SVG element tells
 * the app where it landed the first time it is drawn, and the animation
 * library listens to all of those messages on the thread that draws the
 * screen. A list of rows with a six-shape icon each sent seventy of them in
 * one frame. One path per icon looks the same (one colour, round caps and
 * joins, nothing see-through laid over itself) and sends one.
 */
export function lineIconPaths(name: LineIconName): IconPaths {
  const known = PATHS[name];
  if (known) return known;
  const stroke: string[] = [];
  const fill: string[] = [];
  const shapes: readonly Shape[] = ICONS[name];
  for (const shape of shapes) {
    if (shape[0] === 'p') (shape[2] ? fill : stroke).push(joinablePath(shape[1]));
    else if (shape[0] === 'c') (shape[4] ? fill : stroke).push(circlePath(shape[1], shape[2], shape[3]));
    else (shape[6] ? fill : stroke).push(rectPath(shape[1], shape[2], shape[3], shape[4], shape[5]));
  }
  const paths = { stroke: stroke.join(' '), fill: fill.join(' ') };
  PATHS[name] = paths;
  return paths;
}

export function LineIcon({ name, size = 20, color, strokeWidth = 1.8 }: LineIconProps) {
  const paths = lineIconPaths(name);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {paths.stroke ? <Path d={paths.stroke} /> : null}
      {paths.fill ? <Path d={paths.fill} fill={color} stroke="none" /> : null}
    </Svg>
  );
}

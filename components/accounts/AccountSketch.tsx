import { memo, useId, useMemo } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Mask, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { SketchMarks, sketchCardHeight } from '@/components/cards/SketchCard';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  ACCOUNT_ART_NAMES,
  CARD_H,
  CARD_W,
  LOOK_LABELS,
  LOOKS,
  accountArtMarks,
  accountThumbViewBox,
  cardTone,
  compactMarks,
  type AccountArt,
  type CardTone,
  type CardToneKind,
} from '@/lib/card-art';

/*
 * An account drawn as its object (Money tab audit, section 2): the sketch-card
 * box, gradient and pen, with the account's name, kind and figure as plain
 * text. A port of `acct()` in docs/money-audit/money-tab-audit.html. Credit
 * cards are drawn by SketchCard; this draws every other type.
 */

const FONT = Platform.OS === 'web' ? Fonts?.sans : undefined;

export type AccountSketchFigure = {
  /** "₹1,13,535". */
  amount: string;
  /** "Balance", "Spent this month". Set in capitals. */
  sub: string;
};

type AccountSketchProps = {
  art: AccountArt;
  /** Top left, bold: "ICICI Bank". */
  name: string;
  /** Under the name, in capitals: "Bank account". */
  kind: string;
  /** Lower left: "•• 8992", "name@icici". */
  idLine?: string;
  /** Bottom left, in capitals: "Pays from ICICI ••8992". */
  foot?: string;
  figure?: AccountSketchFigure | null;
  width: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

function useTone(tone: CardToneKind): CardTone {
  const { mood, mode } = useThemeTokens();
  return useMemo(() => cardTone(mood.themeColor, mode, tone), [mode, mood.themeColor, tone]);
}

/** Callers build `art` fresh each render; memoise on what it says, not on the object. */
const useArtMarks = (art: AccountArt, t: CardTone, thumb: boolean) => {
  const { kind, tone, drawing, portrait } = art;
  return useMemo(
    () => compactMarks(accountArtMarks({ kind, tone, drawing, portrait }, t), { thumb }),
    [kind, tone, drawing, portrait, t, thumb]
  );
};

const sameArt = (a: AccountArt, b: AccountArt) =>
  a.kind === b.kind && a.tone === b.tone && a.drawing === b.drawing && a.portrait === b.portrait;

/** Text that must stop before the picture: cut on whole characters, with an ellipsis. */
const clip = (text: string, max: number) => {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
};

function AccountSketchBase({ art, name, kind, idLine, foot, figure, width, style, testID }: AccountSketchProps) {
  const t = useTone(art.tone);
  const marks = useArtMarks(art, t, false);
  const id = `a${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const height = sketchCardHeight(width, false);
  // A passbook has a stitched spine down its left edge; a debit card a chip.
  const spine = art.kind === 'bank';
  const chip = art.kind === 'debit';
  const x0 = spine ? 28 : 22;
  const label = [name, kind, figure ? `${figure.sub} ${figure.amount}` : null, foot].filter(Boolean).join(', ');

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[{ width, height }, style]}>
      <Svg width={width} height={height} viewBox={`0 0 ${CARD_W} ${CARD_H}`}>
        <Defs>
          <LinearGradient id={`${id}g`} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0" stopColor={t.top} />
            <Stop offset="1" stopColor={t.bot} />
          </LinearGradient>
          {/* The drawing fades out on the side the text sits. */}
          <LinearGradient id={`${id}f`} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0.34" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.62" stopColor="#FFFFFF" stopOpacity={1} />
          </LinearGradient>
          <Mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width={CARD_W} height={CARD_H}>
            <Rect x="0" y="0" width={CARD_W} height={CARD_H} fill={`url(#${id}f)`} />
          </Mask>
          <ClipPath id={`${id}c`}>
            <Rect x="0" y="0" width={CARD_W} height={CARD_H} rx={16} />
          </ClipPath>
        </Defs>
        <G clipPath={`url(#${id}c)`}>
          <Rect x="0" y="0" width={CARD_W} height={CARD_H} fill={`url(#${id}g)`} />
          <G mask={`url(#${id}m)`}>
            <SketchMarks marks={marks} />
          </G>
          {spine ? (
            <Path d="M13 10V206" fill="none" stroke={t.line} strokeOpacity={0.55} strokeWidth={1.1} strokeDasharray="5 4" />
          ) : null}
        </G>
        <Rect x={0.5} y={0.5} width={CARD_W - 1} height={CARD_H - 1} rx={15.5} fill="none" stroke={t.edge} />
        {chip ? (
          <G fill="none" stroke={t.text} strokeOpacity={0.62} strokeWidth={1.2} strokeLinecap="round">
            <Rect x={22} y={80} width={40} height={30} rx={6} />
            <Path d="M22 91h11M22 99h11M51 91h11M51 99h11M33 80v30M51 80v30" />
          </G>
        ) : null}
        <SvgText x={x0} y={36} fontFamily={FONT} fontSize={16} fontWeight="700" fill={t.text}>
          {clip(name, 22)}
        </SvgText>
        <SvgText x={x0} y={52} fontFamily={FONT} fontSize={9} fontWeight="600" letterSpacing={1.6} fill={t.soft}>
          {kind.toUpperCase()}
        </SvgText>
        {figure ? (
          <>
            <SvgText
              x={320}
              y={36}
              textAnchor="end"
              fontFamily={FONT}
              fontSize={20}
              fontWeight="800"
              fill={t.text}>
              {figure.amount}
            </SvgText>
            <SvgText
              x={320}
              y={52}
              textAnchor="end"
              fontFamily={FONT}
              fontSize={9}
              fontWeight="600"
              letterSpacing={1.4}
              fill={t.soft}>
              {figure.sub.toUpperCase()}
            </SvgText>
          </>
        ) : null}
        {idLine ? (
          <SvgText x={x0} y={170} fontFamily={FONT} fontSize={13} fontWeight="500" letterSpacing={0.4} fill={t.text}>
            {clip(idLine, 26)}
          </SvgText>
        ) : null}
        {foot ? (
          <SvgText x={x0} y={195} fontFamily={FONT} fontSize={10} fontWeight="600" letterSpacing={1.4} fill={t.soft}>
            {clip(foot.toUpperCase(), 30)}
          </SvgText>
        ) : null}
      </Svg>
    </View>
  );
}

export const AccountSketch = memo(
  AccountSketchBase,
  (prev, next) =>
    sameArt(prev.art, next.art) &&
    prev.name === next.name &&
    prev.kind === next.kind &&
    prev.idLine === next.idLine &&
    prev.foot === next.foot &&
    prev.figure?.amount === next.figure?.amount &&
    prev.figure?.sub === next.figure?.sub &&
    prev.width === next.width &&
    prev.style === next.style &&
    prev.testID === next.testID
);

type AccountThumbProps = {
  art: AccountArt;
  /** Square tiles by default (list rows); a width and height for other boxes. */
  size?: number;
  width?: number;
  height?: number;
  radius?: number;
  testID?: string;
};

/**
 * The object's picture without its text: the 36dp tile on a list row, the
 * Look picker's swatches. No second pen pass at this size.
 */
function AccountThumbBase({ art, size = 36, width, height, radius = 9, testID }: AccountThumbProps) {
  const t = useTone(art.tone);
  const { colors } = useThemeTokens();
  const marks = useArtMarks(art, t, true);
  const id = `t${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const w = width ?? size;
  const h = height ?? size;
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      // A theme border, not the tone's own white edge: a Pale thumb on a
      // light row would otherwise have no edge at all.
      style={[styles.thumb, { width: w, height: h, borderRadius: radius, borderColor: colors.border }]}>
      <Svg width={w} height={h} viewBox={accountThumbViewBox(art)} preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={`${id}g`} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0" stopColor={t.top} />
            <Stop offset="1" stopColor={t.bot} />
          </LinearGradient>
        </Defs>
        <Rect x="-200" y="-200" width="800" height="800" fill={`url(#${id}g)`} />
        <SketchMarks marks={marks} />
      </Svg>
    </View>
  );
}

export const AccountThumb = memo(
  AccountThumbBase,
  (prev, next) =>
    sameArt(prev.art, next.art) &&
    prev.size === next.size &&
    prev.width === next.width &&
    prev.height === next.height &&
    prev.radius === next.radius &&
    prev.testID === next.testID
);

/**
 * "Look" (audit L1): the four tones, each shown as a small version of the
 * account's own drawing in the current mood and Light/Dark, so the choice
 * always shows and never clashes. Replaces the colour swatches.
 */
export function LookPicker({
  art,
  value,
  onChange,
}: {
  /** The account's object; its tone is ignored, each swatch sets its own. */
  art: Omit<AccountArt, 'tone'>;
  value: CardToneKind;
  onChange: (tone: CardToneKind) => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={`Look for this ${ACCOUNT_ART_NAMES[art.kind].toLowerCase()}`} style={styles.looks}>
      {LOOKS.map((tone) => {
        const selected = tone === value;
        return (
          <PressableView
            key={tone}
            testID={`account-look-${tone}`}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${LOOK_LABELS[tone]} look`}
            onPress={() => onChange(tone)}
            style={[
              styles.look,
              { borderColor: selected ? colors.selectedBorder : 'transparent', backgroundColor: selected ? colors.selectedFill : 'transparent' },
            ]}
            pressedStyle={styles.pressed}>
            <AccountThumb art={{ ...art, tone }} width={60} height={40} radius={8} />
            <ThemedText
              numberOfLines={1}
              style={[styles.lookLabel, { color: colors.text, fontWeight: selected ? '700' : '500' }]}>
              {LOOK_LABELS[tone]}
            </ThemedText>
          </PressableView>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  looks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  look: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderRadius: 12,
  },
  lookLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.7,
  },
});

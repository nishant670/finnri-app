import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  accentTextOn,
  contrastRatio,
  getMoodColors,
  TEXT_MIN_CONTRAST,
  ThemeMoods,
} from '@/constants/theme';

/**
 * Audit A11Y-1: the accent was being used as a text colour. Finnri's coral on
 * its light background is 2.2:1, where WCAG AA asks 4.5:1 for words, so
 * "Remind", "Add income", "See all" and about thirty more labels were faint.
 * `accentText` is the accent where it can be read and the ink where it cannot.
 */

const moods = Object.keys(ThemeMoods) as (keyof typeof ThemeMoods)[];
const modes = ['light', 'dark'] as const;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const appSources = () =>
  [...sourceFiles(join(process.cwd(), 'app')), ...sourceFiles(join(process.cwd(), 'components'))].map((file) => ({
    name: file.replace(`${process.cwd()}/`, ''),
    lines: readFileSync(file, 'utf8').split('\n'),
  }));

describe('contrastRatio', () => {
  it('measures the pairs the audit measured', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    // Appendix ux_contrast.txt: coral on the white card, 2.34.
    expect(contrastRatio('#FF8865', '#FFFFFF')).toBeCloseTo(2.34, 2);
    // Order does not matter.
    expect(contrastRatio('#FFFFFF', '#FF8865')).toBeCloseTo(2.34, 2);
  });
});

describe('accentTextOn', () => {
  it('keeps the accent only when every surface can carry it', () => {
    expect(accentTextOn('#1A1A1A', '#FF8865', '#FFFFFF')).toBe('#FF8865');
    expect(accentTextOn('#FFFFFF', '#FF8865', '#2D2D2D')).toBe('#2D2D2D');
    expect(accentTextOn(['#1A1A1A', '#FFFFFF'], '#FF8865', '#2D2D2D')).toBe('#2D2D2D');
  });
});

describe('the accent-text roles', () => {
  it.each(moods.flatMap((mood) => modes.map((mode) => [mood, mode] as const)))(
    '%s %s: readable on every surface the role is for',
    (mood, mode) => {
      const colors = getMoodColors(mood)[mode];

      expect(contrastRatio(colors.accentText, colors.card)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
      expect(contrastRatio(colors.accentText, colors.background)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
      expect(contrastRatio(colors.accentTextOnSecondary, colors.secondary)).toBeGreaterThanOrEqual(
        TEXT_MIN_CONTRAST
      );

      // Never a third colour: the mood's accent, or the mood's ink.
      expect([colors.accent, colors.text]).toContain(colors.accentText);
      expect([colors.accent, colors.text]).toContain(colors.accentTextOnSecondary);
    }
  );

  it('is the ink on Finnri light and stays coral on Finnri dark', () => {
    const { light, dark } = getMoodColors('finnri');
    expect(light.accentText).toBe(light.text);
    expect(dark.accentText).toBe(dark.accent);
  });

  it('keeps the accent wherever the accent already passes', () => {
    for (const mood of moods) {
      for (const mode of modes) {
        const colors = getMoodColors(mood)[mode];
        const passes =
          contrastRatio(colors.accent, colors.card) >= TEXT_MIN_CONTRAST &&
          contrastRatio(colors.accent, colors.background) >= TEXT_MIN_CONTRAST;
        expect(colors.accentText).toBe(passes ? colors.accent : colors.text);
      }
    }
  });
});

describe('no screen writes words in the raw accent', () => {
  /**
   * `color:` in a style object only ever colours text, so this catches a label
   * and never an icon (icons take `color={…}` as a prop).
   *
   * One line is still waiting: the PIN screen's "Forgot PIN?" sits inside the
   * lines finnri-app#240 rewrites. Change it and empty this list once that
   * pull request is merged.
   */
  const waiting = ['components/auth/AuthPinLoginScreen.tsx'];

  it('uses accentText, not accent or tint, as a text colour', () => {
    const rawAccent = /\bcolor:\s*[A-Za-z.]*\.(?:accent|tint)\b(?!Text)/;
    const violations = appSources()
      .filter((file) => !waiting.includes(file.name))
      .flatMap((file) =>
        file.lines.flatMap((line, index) => (rawAccent.test(line) ? [`${file.name}:${index + 1}`] : []))
      );
    expect(violations).toEqual([]);
  });

  it('still finds the line that is waiting, so the list cannot go stale', () => {
    const source = readFileSync(join(process.cwd(), waiting[0]), 'utf8');
    expect(source).toMatch(/color:\s*theme\.accent\b(?!Text)/);
  });

  it('writes captions in the muted role, not the text colour at 60%', () => {
    // `${colors.text}99` was 3.9:1 on a card; `muted` is 6.1:1.
    const sixtyPercent = /text\}99\b/;
    const violations = appSources().flatMap((file) =>
      file.lines.flatMap((line, index) => (sixtyPercent.test(line) ? [`${file.name}:${index + 1}`] : []))
    );
    expect(violations).toEqual([]);
  });
});

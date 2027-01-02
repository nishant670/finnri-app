import { render } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { joinablePath, LineIcon, lineIconPaths } from '@/components/ui/LineIcon';

/**
 * A drawn icon is one stroked path (and one filled path where it has dots),
 * not an element per shape. On Android every SVG element reports where it
 * landed the first time it is drawn, on the thread that draws the screen, so
 * a list of rows with a six-shape icon each cost one long frame.
 */

describe('joinablePath', () => {
  it('leaves a path that opens with a capital M alone', () => {
    expect(joinablePath('M5 11h14')).toBe('M5 11h14');
  });

  it('turns an opening small m into a capital M and keeps its lines relative', () => {
    expect(joinablePath('m15 6-6 6 6 6')).toBe('M15 6l-6 6 6 6');
    expect(joinablePath('m9 9 6 6')).toBe('M9 9l 6 6');
    expect(joinablePath('m4 20 11-11')).toBe('M4 20l 11-11');
    expect(joinablePath('m10 9.5 5 2.5-5 2.5Z')).toBe('M10 9.5l 5 2.5-5 2.5Z');
  });

  it('adds no line command when the move is followed by a command of its own', () => {
    expect(joinablePath('m3 3h4')).toBe('M3 3h4');
    expect(joinablePath('m12 9.500 5 5')).toBe('M12 9.500l 5 5');
  });
});

describe('lineIconPaths', () => {
  it('puts a circle and its strokes in one stroked path', () => {
    const { stroke, fill } = lineIconPaths('xc');
    expect(stroke).toBe('M3 12a9 9 0 1 1 18 0a9 9 0 1 1 -18 0Z M9 9l 6 6 M15 9l-6 6');
    expect(fill).toBe('');
  });

  it('puts filled dots in one filled path', () => {
    const { stroke, fill } = lineIconPaths('dots');
    expect(stroke).toBe('');
    expect(fill.match(/M/g)).toHaveLength(3);
  });

  it('draws a rounded rectangle as a path of its own corners', () => {
    const { stroke } = lineIconPaths('film');
    // 17 × 14 from (3.5, 5) with a radius of 2.
    expect(stroke.startsWith('M5.5 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-13a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2Z')).toBe(
      true
    );
  });
});

/** Every element of a rendered tree, flattened. */
const elements = (json: ReactTestRendererJSON | ReactTestRendererJSON[] | null): ReactTestRendererJSON[] => {
  if (!json) return [];
  if (Array.isArray(json)) return json.flatMap(elements);
  const children = (json.children ?? []).filter(
    (child): child is ReactTestRendererJSON => typeof child !== 'string'
  );
  return [json, ...children.flatMap(elements)];
};

describe('LineIcon', () => {
  it('renders one path for a many-shape icon, and no circle or rectangle elements', async () => {
    const all = elements((await render(<LineIcon name="car" color="#222222" />)).toJSON());
    expect(all.filter((node) => node.type === 'RNSVGPath')).toHaveLength(1);
    expect(all.filter((node) => node.type === 'RNSVGCircle' || node.type === 'RNSVGRect')).toHaveLength(0);
  });

  it('renders the filled dots as one path', async () => {
    const all = elements((await render(<LineIcon name="dots" color="#222222" />)).toJSON());
    expect(all.filter((node) => node.type === 'RNSVGPath')).toHaveLength(1);
    expect(all.filter((node) => node.type === 'RNSVGCircle')).toHaveLength(0);
  });
});

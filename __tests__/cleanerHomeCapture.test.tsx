/**
 * Cleaner screens, step 1: Home (../docs/declutter/PROPOSAL_2026-12-17.md).
 * Quick prompts are chips only, hidden until the user has one, and the
 * capture bar has a camera.
 */
import { act, render, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { CollapsibleCapture } from '@/components/home/CollapsibleCapture';
import { QuickPrompts } from '@/components/home/QuickPrompts';
import { useAuthStore } from '@/hooks/use-auth-store';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

describe('Quick prompts: chips only', () => {
  const originalFetch = global.fetch;
  const respondWith = (prompts: unknown[]) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => prompts,
      text: async () => JSON.stringify(prompts),
    })) as unknown as typeof fetch;
  };
  beforeEach(() => act(() => useAuthStore.setState({ token: 'test-token' })));
  afterEach(async () => {
    global.fetch = originalFetch;
    await act(() => useAuthStore.setState({ token: null }));
  });
  const props = { onSelect: jest.fn(), onAdd: jest.fn(), onLongPress: jest.fn() };

  it('shows nothing at all until the user has a prompt', async () => {
    respondWith([]);
    const screen = await render(<QuickPrompts {...props} />);
    await waitFor(() => expect(screen.queryByTestId('quick-prompts-skeleton')).toBeNull());
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('quick-prompts')).toBeNull();
    expect(screen.queryByText('Quick prompts')).toBeNull();
  });

  it('shows the chips with no heading', async () => {
    respondWith([
      { id: 1, title: 'Morning Coffee', amount: 180, mode: 'UPI', category: 'Food & Drinks', icon: 'food' },
    ]);
    const screen = await render(<QuickPrompts {...props} />);
    expect(await screen.findByText('Morning Coffee')).toBeTruthy();
    expect(screen.getByTestId('quick-prompts')).toBeTruthy();
    expect(screen.queryByText('Quick prompts')).toBeNull();
  });
});

describe('Capture bar', () => {
  function Bar({ onScanPress, isRecording = false }: { onScanPress?: () => void; isRecording?: boolean }) {
    const scrollY = useSharedValue(0);
    return (
      <CollapsibleCapture
        scrollY={scrollY}
        onExpand={jest.fn()}
        onMicPress={jest.fn()}
        onAddPress={jest.fn()}
        onScanPress={onScanPress}
        isRecording={isRecording}
        onExpandedHeightChange={jest.fn()}>
        <Text>card</Text>
      </CollapsibleCapture>
    );
  }

  // The bar is drawn under the open card (opacity 0, no touches) until the
  // card collapses on scroll, which a test cannot drive; so these check that
  // the button is there. Its tap was checked on a device.
  const scanButtons = (screen: Awaited<ReturnType<typeof render>>) =>
    screen.queryAllByTestId('capture-bar-scan', { includeHiddenElements: true });

  it('has a camera labelled "Scan a bill", before the + and the mic', async () => {
    const screen = await render(<Bar onScanPress={jest.fn()} />);
    const [button] = scanButtons(screen);
    expect(button.props.accessibilityLabel).toBe('Scan a bill');
    expect(button.props.accessibilityRole).toBe('button');
    const labels = screen
      .getAllByRole('button', { includeHiddenElements: true })
      .map((node) => node.props.accessibilityLabel);
    expect(labels.indexOf('Scan a bill')).toBeGreaterThan(-1);
    expect(labels.indexOf('Scan a bill')).toBeLessThan(labels.indexOf('Add manually'));
  });

  it('hides the camera while recording, and without a scan handler', async () => {
    expect(scanButtons(await render(<Bar onScanPress={jest.fn()} isRecording />))).toHaveLength(0);
    expect(scanButtons(await render(<Bar />))).toHaveLength(0);
  });
});

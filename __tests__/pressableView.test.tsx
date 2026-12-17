import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { PressableView } from '@/components/ui/PressableView';
import { ReceiptSourceSheet } from '@/components/transactions/ReceiptSourceSheet';

// NativeWind drops a `style={({ pressed }) => …}` callback on a device, and
// every rule in it: the bill-scan sheet's rows lost their layout and labels.
// PressableView takes plain styles and lays the pressed look over them.
describe('PressableView', () => {
  it('keeps its layout always and adds the pressed look only while pressed', async () => {
    const onPressIn = jest.fn();
    const screen = await render(
      <PressableView
        testID="target"
        onPressIn={onPressIn}
        style={{ flexDirection: 'row', padding: 12 }}
        pressedStyle={{ opacity: 0.5 }}>
        <Text>Take a photo</Text>
      </PressableView>
    );
    const target = () => StyleSheet.flatten(screen.getByTestId('target').props.style);
    expect(target()).toMatchObject({ flexDirection: 'row', padding: 12 });
    expect(target().opacity).toBeUndefined();

    await fireEvent(screen.getByTestId('target'), 'pressIn');
    expect(target()).toMatchObject({ flexDirection: 'row', opacity: 0.5 });
    expect(onPressIn).toHaveBeenCalledTimes(1);

    await fireEvent(screen.getByTestId('target'), 'pressOut');
    expect(target().opacity).toBeUndefined();
  });
});

// Audit A11Y-2: 113 touchables were under 44 dp even with their own hitSlop.
// A PressableView now measures itself and takes the slop it is short of.
describe('PressableView touch area', () => {
  const laidOut = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  const slopOf = (screen: Awaited<ReturnType<typeof render>>) => screen.getByTestId('target').props.hitSlop;

  it('pads a 32 dp chip out to 48 dp without moving it', async () => {
    const screen = await render(
      <PressableView testID="target" style={{ height: 32, width: 32 }}>
        <Text>×</Text>
      </PressableView>
    );
    expect(slopOf(screen)).toBeUndefined();

    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(32, 32));
    expect(slopOf(screen)).toEqual({ top: 8, bottom: 8, left: 8, right: 8 });
    expect(StyleSheet.flatten(screen.getByTestId('target').props.style)).toMatchObject({ height: 32, width: 32 });
  });

  it('pads only the short side of a wide row', async () => {
    const screen = await render(
      <PressableView testID="target">
        <Text>See all</Text>
      </PressableView>
    );
    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(320, 40));
    expect(slopOf(screen)).toEqual({ top: 4, bottom: 4, left: 0, right: 0 });
  });

  it('leaves a target that is already big enough alone', async () => {
    const screen = await render(
      <PressableView testID="target">
        <Text>Save</Text>
      </PressableView>
    );
    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(200, 52));
    expect(slopOf(screen)).toBeUndefined();
  });

  it("keeps the caller's own slop where it reaches further", async () => {
    const screen = await render(
      <PressableView testID="target" hitSlop={12}>
        <Text>Undo</Text>
      </PressableView>
    );
    expect(slopOf(screen)).toBe(12);

    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(60, 20));
    // 20 dp tall needs 14 above and below; 60 dp wide needs nothing, so the caller's 12 stays.
    expect(slopOf(screen)).toEqual({ top: 14, bottom: 14, left: 12, right: 12 });
  });

  it('gives a collapsed row no unseen target', async () => {
    const screen = await render(
      <PressableView testID="target">
        <Text>Folded</Text>
      </PressableView>
    );
    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(320, 0));
    expect(slopOf(screen)).toBeUndefined();
  });

  it("still tells the caller's own onLayout", async () => {
    const onLayout = jest.fn();
    const screen = await render(
      <PressableView testID="target" onLayout={onLayout}>
        <Text>Row</Text>
      </PressableView>
    );
    await fireEvent(screen.getByTestId('target'), 'layout', laidOut(100, 36));
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(slopOf(screen)).toEqual({ top: 6, bottom: 6, left: 0, right: 0 });
  });
});

describe('ReceiptSourceSheet', () => {
  it('lays each choice out as a row with its label and hint', async () => {
    const onChoose = jest.fn();
    const screen = await render(
      <ReceiptSourceSheet visible onChoose={onChoose} onClose={jest.fn()} />
    );
    const camera = screen.getByTestId('receipt-source-camera');
    expect(StyleSheet.flatten(camera.props.style)).toMatchObject({ flexDirection: 'row' });
    expect(screen.getByText('Take a photo')).toBeTruthy();
    expect(screen.getByText('A bill or payment screenshot you already have')).toBeTruthy();
    await fireEvent.press(screen.getByText('Choose a photo'));
    expect(onChoose).toHaveBeenCalledWith('library');
  });
});

import {
  beginLaunch,
  handOverCapture,
  requestTyping,
  settleLaunch,
  takeCapture,
  takeTypingRequest,
  useLaunchHandoff,
} from '@/lib/launch-handoff';

beforeEach(() => {
  useLaunchHandoff.setState({
    settled: false,
    captureUri: null,
    lastCaptureUri: null,
    typingRequested: false,
  });
});

describe('launch hand-off', () => {
  it('holds a widget recording across a Home remount until it is taken', () => {
    beginLaunch();
    handOverCapture('file:///cache/a.m4a');
    // The Home under the splash is replaced; the recording is still waiting.
    expect(useLaunchHandoff.getState().settled).toBe(false);
    expect(useLaunchHandoff.getState().captureUri).toBe('file:///cache/a.m4a');

    settleLaunch();
    expect(takeCapture()).toBe('file:///cache/a.m4a');
    expect(takeCapture()).toBeNull();
  });

  it('never hands over the same recording twice', () => {
    handOverCapture('file:///cache/a.m4a');
    expect(takeCapture()).toBe('file:///cache/a.m4a');
    // The same deep link delivered again (a remount re-reading the URL).
    handOverCapture('file:///cache/a.m4a');
    expect(takeCapture()).toBeNull();
    handOverCapture('file:///cache/b.m4a');
    expect(takeCapture()).toBe('file:///cache/b.m4a');
  });

  it('unsettles on a fresh root mount, so a new activity waits for its own splash', () => {
    settleLaunch();
    beginLaunch();
    expect(useLaunchHandoff.getState().settled).toBe(false);
  });

  it('reads the typing request once', () => {
    requestTyping();
    expect(takeTypingRequest()).toBe(true);
    expect(takeTypingRequest()).toBe(false);
  });
});

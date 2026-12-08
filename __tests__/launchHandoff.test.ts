import {
  beginLaunch,
  handOverCapture,
  requestTyping,
  settleLaunch,
  settleLaunchFor,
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

    settleLaunch({ toHome: true });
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
    settleLaunch({ toHome: true });
    beginLaunch();
    expect(useLaunchHandoff.getState().settled).toBe(false);
  });

  it('reads the typing request once', () => {
    requestTyping();
    expect(takeTypingRequest()).toBe(true);
    expect(takeTypingRequest()).toBe(false);
  });

  it('drops a hand-off when the launch is headed to sign-in, not Home', () => {
    beginLaunch();
    handOverCapture('file:///cache/a.m4a');
    requestTyping();
    settleLaunch({ toHome: false });
    expect(takeCapture()).toBeNull();
    expect(takeTypingRequest()).toBe(false);
  });

  it('settles by where the splash is going: Home keeps it, the PIN screen waits, others drop it', () => {
    beginLaunch();
    handOverCapture('file:///cache/a.m4a');
    settleLaunchFor('/lock');
    expect(useLaunchHandoff.getState()).toMatchObject({ settled: false, captureUri: 'file:///cache/a.m4a' });

    settleLaunchFor('/(tabs)');
    expect(useLaunchHandoff.getState()).toMatchObject({ settled: true, captureUri: 'file:///cache/a.m4a' });

    beginLaunch();
    settleLaunchFor({ pathname: '/invite/split/[token]', params: { token: 't' } });
    expect(useLaunchHandoff.getState()).toMatchObject({ settled: true, captureUri: null });
  });
});

/**
 * "Share → Finnri" for bank texts (B7 route C): the read-once hand-over from
 * `FinnriShareActivity`, the link it opens, and the manifest entry that makes
 * Finnri a share target without any SMS permission.
 */
import { isHeldLaunchLink, redirectSystemPath } from '@/app/+native-intent';
import { useLaunchHandoff } from '@/lib/launch-handoff';
import { markAppLaunching, markAppOpen } from '@/lib/push-tap';
import {
  SHARED_TEXT_MAX_AGE_MS,
  SHARED_TEXT_PATH,
  dropSharedText,
  takeSharedText,
} from '@/lib/shared-text';

const NOW = 1_765_400_000_000;

/** The native side: what `FinnriShareActivity` stored, cleared on every read. */
const nativeWith = (text: string | null, at = NOW) => {
  let waiting = text === null ? null : { text, at };
  return {
    takeSharedText: jest.fn(() => {
      const shared = waiting;
      waiting = null;
      return shared;
    }),
    dropSharedText: jest.fn(() => {
      waiting = null;
    }),
  };
};

describe('takeSharedText', () => {
  it('hands a fresh share over once', () => {
    const native = nativeWith('Sent Rs.250.00 To SWIGGY');
    expect(takeSharedText(NOW + 1000, native)).toBe('Sent Rs.250.00 To SWIGGY');
    expect(takeSharedText(NOW + 2000, native)).toBeNull();
  });

  it('drops a share nobody opened in time, and one from a clock that moved', () => {
    expect(takeSharedText(NOW + SHARED_TEXT_MAX_AGE_MS + 1, nativeWith('old'))).toBeNull();
    expect(takeSharedText(NOW - SHARED_TEXT_MAX_AGE_MS - 1, nativeWith('ahead'))).toBeNull();
    expect(takeSharedText(NOW + SHARED_TEXT_MAX_AGE_MS, nativeWith('just in time'))).toBe(
      'just in time'
    );
  });

  it('a stale share is still cleared, so it can never turn up later', () => {
    const native = nativeWith('old');
    takeSharedText(NOW + SHARED_TEXT_MAX_AGE_MS + 1, native);
    expect(native.takeSharedText).toHaveBeenCalledTimes(1);
    expect(takeSharedText(NOW, native)).toBeNull();
  });

  it('nothing on iOS, web or a build without the native side, and never a crash', () => {
    expect(takeSharedText(NOW, null)).toBeNull();
    expect(takeSharedText(NOW, {})).toBeNull();
    expect(takeSharedText(NOW, nativeWith('   '))).toBeNull();
    expect(
      takeSharedText(NOW, {
        takeSharedText: () => {
          throw new Error('no context');
        },
      })
    ).toBeNull();
    expect(() => dropSharedText(null)).not.toThrow();
  });

  it('signing out drops a share no inbox has taken yet', () => {
    const native = nativeWith('Sent Rs.250.00 To SWIGGY');
    dropSharedText(native);
    expect(takeSharedText(NOW, native)).toBeNull();
  });
});

describe('the link a share opens', () => {
  beforeEach(() => {
    useLaunchHandoff.setState({
      settled: false,
      captureUri: null,
      lastCaptureUri: null,
      typingRequested: false,
    });
    markAppOpen();
  });

  it('is held when it starts the app, in every variant, and opens the inbox once open', () => {
    for (const url of ['com.finnri.app://sms-inbox', 'com.finnri.app.preview://sms-inbox']) {
      markAppLaunching();
      expect(redirectSystemPath({ path: url, initial: true })).toBe('/');
      const open = jest.fn();
      markAppOpen(open);
      expect(open).toHaveBeenCalledWith(SHARED_TEXT_PATH);
    }
  });

  it('waits behind the PIN screen, and is not taken for a widget link', () => {
    markAppLaunching();
    expect(redirectSystemPath({ path: 'com.finnri.app://sms-inbox', initial: false })).toBeNull();
    expect(useLaunchHandoff.getState()).toMatchObject({ captureUri: null, typingRequested: false });
    const open = jest.fn();
    markAppOpen(open);
    expect(open).toHaveBeenCalledWith('/sms-inbox');
  });

  it('is routed once the launch is settled', () => {
    useLaunchHandoff.setState({ settled: true });
    expect(redirectSystemPath({ path: 'com.finnri.app://sms-inbox', initial: false })).toBe(
      'com.finnri.app://sms-inbox'
    );
  });

  it('holds the inbox only, not a lookalike', () => {
    expect(isHeldLaunchLink('/sms-inbox')).toBe(true);
    expect(isHeldLaunchLink('/sms-inbox?from=share')).toBe(true);
    expect(isHeldLaunchLink('/sms-inboxes')).toBe(false);
    expect(isHeldLaunchLink('/sms')).toBe(false);
  });
});

describe('the Android share target', () => {
  const manifestWith = async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const withFinnriAndroidCapture = require('../plugins/withFinnriAndroidCapture');
    const config = withFinnriAndroidCapture({
      name: 'Finnri',
      slug: 'ez-money',
      android: { package: 'com.finnri.app' },
    });
    const result = await config.mods.android.manifest({
      ...config,
      modResults: { manifest: { $: {}, application: [{ $: {} }] } },
      modRequest: { platform: 'android', modName: 'manifest', introspect: false },
    });
    return result.modResults.manifest;
  };

  it('takes plain text sent to it, and asks for no permission', async () => {
    const manifest = await manifestWith();
    const share = manifest.application[0].activity.find(
      (activity: any) => activity.$['android:name'] === '.FinnriShareActivity'
    );
    expect(share.$).toMatchObject({
      'android:exported': 'true',
      'android:excludeFromRecents': 'true',
      'android:noHistory': 'true',
      // Never the root of Finnri's own task (a repeat share was lost on a device).
      'android:taskAffinity': '',
    });
    expect(share['intent-filter']).toEqual([
      {
        action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/plain' } }],
      },
    ]);
    expect(share.$['android:permission']).toBeUndefined();
    expect(manifest['uses-permission']).toBeUndefined();
    expect(JSON.stringify(manifest)).not.toMatch(/SMS/i);
  });
});

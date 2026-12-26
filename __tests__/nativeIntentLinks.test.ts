import { inAppPath, isHeldLaunchLink, redirectSystemPath } from '@/app/+native-intent';
import { takeWidgetLink, useLaunchHandoff } from '@/lib/launch-handoff';
import { isSplitInviteLink, markAppLaunching, markAppOpen } from '@/lib/push-tap';

const reset = (settled: boolean) =>
  useLaunchHandoff.setState({ settled, captureUri: null, lastCaptureUri: null, typingRequested: false });

describe('inAppPath', () => {
  it('reads every kind of link the app receives as an in-app path', () => {
    expect(inAppPath('finnri://invite/split/abc')).toBe('/invite/split/abc');
    expect(inAppPath('https://finnri.app/invite/split/abc?x=1')).toBe('/invite/split/abc?x=1');
    expect(inAppPath('https://finnri.app')).toBe('/');
    expect(inAppPath('com.finnri.app://?compose=type')).toBe('/?compose=type');
    expect(inAppPath('com.finnri.app.debug://?captureFile=a')).toBe('/?captureFile=a');
    expect(inAppPath('/billing')).toBe('/billing');
  });
});

describe('takeWidgetLink', () => {
  beforeEach(() => reset(false));

  it('hands a recording over, decoded the way the router decodes the param', () => {
    expect(takeWidgetLink(`/?captureFile=${encodeURIComponent('file:///cache/a b.m4a')}`)).toBe(true);
    expect(useLaunchHandoff.getState().captureUri).toBe('file:///cache/a b.m4a');
  });

  it('takes the keyboard button as a typing request', () => {
    expect(takeWidgetLink('/?compose=type')).toBe(true);
    expect(useLaunchHandoff.getState().typingRequested).toBe(true);
  });

  it('owns a bare Home link without handing anything over', () => {
    expect(takeWidgetLink('/')).toBe(true);
    expect(useLaunchHandoff.getState()).toMatchObject({ captureUri: null, typingRequested: false });
  });

  it('leaves every other screen alone', () => {
    expect(takeWidgetLink('/invite/split/abc')).toBe(false);
    expect(takeWidgetLink('/billing?captureFile=x')).toBe(false);
    expect(useLaunchHandoff.getState().captureUri).toBeNull();
  });
});

describe('redirectSystemPath', () => {
  it('routes links as before once the launch is settled', () => {
    reset(true);
    expect(redirectSystemPath({ path: 'finnri://invite/split/abc', initial: false })).toBe('finnri://invite/split/abc');
    expect(redirectSystemPath({ path: 'finnri://emi-plans/4/dues/9', initial: false })).toBe('finnri://emi-plans/4?due=9');
    expect(redirectSystemPath({ path: 'com.finnri.app:/oauth2redirect?code=1', initial: false })).toBeNull();
  });

  it('routes nothing while the launch is unsettled, except the link that starts the app', () => {
    reset(false);
    expect(redirectSystemPath({ path: 'com.finnri.app://?captureFile=f1', initial: false })).toBeNull();
    expect(useLaunchHandoff.getState().captureUri).toBe('f1');
    expect(redirectSystemPath({ path: 'finnri://invite/split/abc', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'com.finnri.app://?captureFile=f2', initial: true })).toBe(
      'com.finnri.app://?captureFile=f2'
    );
  });
});

describe('the link that starts the app', () => {
  beforeEach(() => {
    reset(false);
    markAppOpen();
  });

  it('opens Home under the splash and holds an invite until the app is open', () => {
    expect(redirectSystemPath({ path: 'finnri://invite/split/abc', initial: true })).toBe('/');
    // The root layout's reset runs after the link may already have arrived.
    markAppLaunching();
    const open = jest.fn();
    markAppOpen(open);
    expect(open).toHaveBeenCalledWith('/invite/split/abc');
  });

  it('holds an App Link and a rewritten EMI month the same way', () => {
    redirectSystemPath({ path: 'https://finnri.app/invite/split/xyz', initial: true });
    const open = jest.fn();
    markAppOpen(open);
    expect(open).toHaveBeenCalledWith('/invite/split/xyz');

    redirectSystemPath({ path: 'finnri://emi-plans/4/dues/9', initial: true });
    markAppOpen(open);
    expect(open).toHaveBeenLastCalledWith('/emi-plans/4?due=9');
  });

  it('opens a held link once only, and the PIN screen leaving another way drops it', () => {
    redirectSystemPath({ path: 'finnri://invite/split/abc', initial: true });
    markAppOpen();
    const open = jest.fn();
    markAppOpen(open);
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves Home and the OAuth redirect alone, and opens Home for any other link', () => {
    expect(redirectSystemPath({ path: 'finnri://', initial: true })).toBe('finnri://');
    expect(redirectSystemPath({ path: 'com.finnri.app:/oauth2redirect?code=1', initial: true })).toBeNull();
    expect(redirectSystemPath({ path: 'finnri://?compose=type', initial: true })).toBe('finnri://?compose=type');
    // An address that doesn't exist used to open its page over the PIN screen.
    for (const path of ['finnri://splits', 'finnri://invite', 'finnri://_sitemap', 'finnri://transactions']) {
      expect(redirectSystemPath({ path, initial: true })).toBe('/');
    }
    expect(redirectSystemPath({ path: 'finnri://expo-development-client/?url=x', initial: true })).toBe('/');
    const open = jest.fn();
    markAppOpen(open);
    expect(open).not.toHaveBeenCalled();
  });

  it('forgets a link from a launch that never finished once a new launch starts plainly', () => {
    redirectSystemPath({ path: 'finnri://invite/split/old', initial: true });
    // The splash never completed (Back on old Android); a fresh MainActivity
    // in the same process starts from the launcher.
    markAppLaunching();
    redirectSystemPath({ path: 'com.finnri.app://?compose=type', initial: true });
    const open = jest.fn();
    markAppOpen(open);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('isHeldLaunchLink / isSplitInviteLink', () => {
  it('holds only the links people are sent', () => {
    expect(isHeldLaunchLink('/invite/split/abc')).toBe(true);
    expect(isHeldLaunchLink('/emi-plans/4?due=9')).toBe(true);
    expect(isHeldLaunchLink('/split/emi-requests/9')).toBe(true);
    expect(isHeldLaunchLink('/')).toBe(false);
    expect(isHeldLaunchLink('/?compose=type')).toBe(false);
    expect(isHeldLaunchLink('/invite')).toBe(false);
    expect(isHeldLaunchLink('/billing')).toBe(false);
    expect(isSplitInviteLink('/invite/split/abc')).toBe(true);
    expect(isSplitInviteLink('/emi-plans/4')).toBe(false);
    expect(isSplitInviteLink({ pathname: '/invite/split/[token]', params: { token: 'a' } })).toBe(false);
  });
});

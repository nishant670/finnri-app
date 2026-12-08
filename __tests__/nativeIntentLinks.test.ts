import { inAppPath, redirectSystemPath } from '@/app/+native-intent';
import { takeWidgetLink, useLaunchHandoff } from '@/lib/launch-handoff';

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

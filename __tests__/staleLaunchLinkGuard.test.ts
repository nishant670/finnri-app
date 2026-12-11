import fs from 'fs';
import path from 'path';

jest.mock('expo/config-plugins', () => ({
  withMainActivity: (config: any, action: (config: any) => any) => action(config),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const withStaleLaunchLinkGuard = require('../plugins/withStaleLaunchLinkGuard');

const template = fs.readFileSync(path.join(__dirname, 'fixtures/MainActivity.sdk57.kt'), 'utf8');
const run = (contents: string, language = 'kt') =>
  withStaleLaunchLinkGuard({ modResults: { contents, language } }).modResults.contents as string;

describe('withStaleLaunchLinkGuard', () => {
  it('drops a restored launch link before super.onCreate', () => {
    const out = run(template);
    const guard = out.indexOf('intent.data = null');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(out.indexOf('super.onCreate(null)'));
  });

  it('keeps a link tapped during a restore as the activity intent', () => {
    const out = run(template);
    expect(out).toContain('override fun onNewIntent(intent: android.content.Intent) {');
    expect(out).toMatch(/super\.onNewIntent\(intent\)\s+setIntent\(intent\)/);
    expect(out.indexOf('fun onNewIntent(')).toBeLessThan(out.indexOf('override fun getMainComponentName('));
  });

  it('is idempotent across prebuilds', () => {
    const once = run(template);
    expect(run(once)).toBe(once);
    expect(once.match(/fun onNewIntent\(/g)).toHaveLength(1);
  });

  it('fails loudly when the template changes', () => {
    expect(() => run(template, 'java')).toThrow('Kotlin');
    expect(() => run(template.replace('override fun getMainComponentName(', 'fun mainName('))).toThrow(
      'getMainComponentName',
    );
  });
});

import fs from 'fs';
import path from 'path';

const appJson = require('../app.json').expo;
const eas = require('../eas.json');

const KEYS = [
  'APP_VARIANT',
  'EXPO_PUBLIC_SENTRY_DSN',
  'SENTRY_ORG',
  'SENTRY_PROJECT',
  'SENTRY_AUTH_TOKEN',
] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

const evaluate = (env: Partial<Record<(typeof KEYS)[number], string>>) => {
  for (const key of KEYS) {
    if (env[key]) process.env[key] = env[key];
    else delete process.env[key];
  }
  return require('../app.config.js')({ config: appJson });
};
const sentryPlugin = (config: { plugins: unknown[] }) =>
  config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === '@sentry/react-native') as
    [string, Record<string, string>] | undefined;

afterAll(() => {
  for (const key of KEYS) {
    if (before[key] === undefined) delete process.env[key];
    else process.env[key] = before[key];
  }
});

describe('crash reporting in the build', () => {
  it('leaves the native build alone without a DSN', () => {
    expect(sentryPlugin(evaluate({}))).toBeUndefined();
  });

  it('names the organization and project, and never the upload token', () => {
    const config = evaluate({
      EXPO_PUBLIC_SENTRY_DSN: 'https://key@o0.ingest.sentry.io/0',
      SENTRY_ORG: 'finnri',
      SENTRY_PROJECT: 'finnri-app',
      SENTRY_AUTH_TOKEN: 'sntrys_secret',
    });
    expect(sentryPlugin(config)?.[1]).toMatchObject({
      organization: 'finnri',
      project: 'finnri-app',
    });
    expect(JSON.stringify(config)).not.toContain('sntrys_secret');
  });

  it('keeps Preview crashes apart from the Play app', () => {
    expect(evaluate({ APP_VARIANT: 'preview' }).extra.releaseEnv).toBe('staging');
    expect(evaluate({}).extra.releaseEnv).toBe('production');
    // The EAS project id must survive the added key.
    expect(evaluate({}).extra.eas.projectId).toBe(appJson.extra.eas.projectId);
  });

  it('never fails a build over a source map upload', () => {
    for (const profile of ['preview', 'production']) {
      expect(eas.build[profile].env.SENTRY_ALLOW_FAILURE).toBe('true');
    }
    // The token belongs on EAS, never in the repository.
    expect(fs.readFileSync(path.join(__dirname, '../eas.json'), 'utf8')).not.toContain(
      'AUTH_TOKEN'
    );
  });
});

import fs from 'fs';
import path from 'path';

const { nativeFingerprint, readRecord } = require('../scripts/native-fingerprint');
const { Refused, checkBundle, parseArgs, profileEnv } = require('../scripts/publish-update');
const { readReleaseNotesIndex, updateRuntimeVersion } = require('../scripts/release-notes-index');
const eas = require('../eas.json');
const appJson = require('../app.json').expo;

const STAGING = eas.build.preview.env.EXPO_PUBLIC_API_URL;
const PRODUCTION = eas.build.production.env.EXPO_PUBLIC_API_URL;

describe('updates without a Play review', () => {
  it('has a runtime number that matches the native side', () => {
    const { runtimeVersion, fingerprint } = readRecord();
    expect(runtimeVersion).toMatch(/^[1-9]\d*$/);
    if (nativeFingerprint() !== fingerprint) {
      throw new Error(
        'Something native changed (a package, app.json, app.config.js, plugins/ or modules/). ' +
          'Run `npm run native:record` and commit native-runtime.json, so updates for the new ' +
          'build never reach phones on the old one. See scripts/native-fingerprint.js.'
      );
    }
  });

  it('starts from the copy on the phone and never waits for the network', () => {
    const config = require('../app.config.js')({ config: appJson });
    expect(config.updates.fallbackToCacheTimeout).toBe(0);
    expect(config.updates.url).toBe(`https://u.expo.dev/${appJson.extra.eas.projectId}`);
    expect(config.runtimeVersion).toBe(updateRuntimeVersion());
  });

  it("never offers the next release's code to a build of the last one", () => {
    const [newest, previous] = readReleaseNotesIndex();
    const { runtimeVersion } = readRecord();
    expect(updateRuntimeVersion([newest])).toBe(`${runtimeVersion}-${newest.versionName}`);
    expect(updateRuntimeVersion([previous])).not.toBe(updateRuntimeVersion([newest]));
  });

  it('leaves the phone-to-phone copy alone, which carries a guest to a new phone', () => {
    const plugin = appJson.plugins.find((entry: unknown) => Array.isArray(entry) && entry[0] === 'expo-secure-store');
    expect(plugin[1].configureAndroidBackup).toBe(false);
  });

  it('keeps staging and production on their own channels', () => {
    expect(eas.build.preview.channel).toBe('preview');
    expect(eas.build.production.channel).toBe('production');
    expect(STAGING).not.toBe(PRODUCTION);
  });
});

describe('publishing an update', () => {
  it('refuses production without the owner, and anything half-said', () => {
    const production = ['--channel', 'production', '--message', 'Fix'];
    expect(() => parseArgs(production)).toThrow(Refused);
    expect(() => parseArgs([...production, '--owner-approved'])).toThrow(Refused);
    expect(parseArgs([...production, '--owner-approved', '--rollout', '10']).rollout).toBe(10);
    expect(parseArgs([...production, '--dry-run']).dryRun).toBe(true);
    expect(() => parseArgs(['--message', 'Fix'])).toThrow(Refused);
    expect(() => parseArgs(['--channel', 'constructor', '--message', 'Fix'])).toThrow(Refused);
    expect(() => parseArgs(['--channel', 'preview'])).toThrow(Refused);
    expect(() => parseArgs(['--channel', 'preview', '--message', '--dry-run'])).toThrow(Refused);
    expect(() => parseArgs(['--channel', 'preview', '--message', 'Fix', '--rollout', '0'])).toThrow(
      Refused
    );
  });

  it("builds with the channel's own settings, whatever the shell holds", () => {
    const shell = {
      PATH: '/bin',
      APP_VARIANT: 'preview',
      EXPO_PUBLIC_API_URL: STAGING,
      EXPO_PUBLIC_OTHER: 'x',
    };
    const env = profileEnv('production', shell);
    expect(env.EXPO_PUBLIC_API_URL).toBe(PRODUCTION);
    expect(env.APP_VARIANT).toBeUndefined();
    expect(env.EXPO_PUBLIC_OTHER).toBeUndefined();
    expect(env.PATH).toBe('/bin');
    expect(profileEnv('preview', shell).APP_VARIANT).toBe('preview');
  });

  it('stops a bundle that talks to the wrong server', () => {
    expect(() => checkBundle(`x${PRODUCTION}x`, 'production')).not.toThrow();
    expect(() => checkBundle(`x${STAGING}x`, 'production')).toThrow(Refused);
    expect(() => checkBundle(`${PRODUCTION} ${STAGING}`, 'production')).toThrow(Refused);
    expect(() => checkBundle(`x${PRODUCTION}x`, 'preview')).toThrow(Refused);
  });

  it('keeps built updates out of git', () => {
    expect(fs.readFileSync(path.join(__dirname, '../.gitignore'), 'utf8')).toContain(
      'dist-update/'
    );
  });
});

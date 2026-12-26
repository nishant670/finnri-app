const fs = require('fs');
const path = require('path');

const { readReleaseNotesIndex, updateRuntimeVersion } = require('./scripts/release-notes-index');

/**
 * Android packaging, which depends on what the build is *for*.
 *
 * The settings that make a directly-installed APK small are the same settings
 * that make a Play Store AAB worse, so they cannot both live in `app.json`:
 *
 * - **Directly installed** (the APK sent to a phone over a link). Everything
 *   any device might need is in the one file, so the file carries whatever is
 *   not stripped out here: four ABIs where a phone runs one, and libraries
 *   stored uncompressed because Play would otherwise have compressed them.
 * - **Play Store** (`production`, an AAB). Play splits the bundle per device
 *   and compresses on the way down, so the upload keeps every ABI and leaves
 *   compression off — doing it here would shrink nothing and cost startup.
 *
 * `EAS_BUILD_PROFILE` is set by EAS on its builders. Locally it is unset, and
 * a local build is one going straight onto a handset, which is why unset means
 * the APK settings rather than the store ones.
 */
const isPlayStoreBundle = process.env.EAS_BUILD_PROFILE === 'production';

/**
 * Sentry's config plugin adds a source-map upload step to the native build,
 * which needs an org, a project and an auth token. Adding it unconditionally
 * would make every build depend on credentials that do not exist yet, so it is
 * added only once a DSN is configured. Until then the native build is exactly
 * what it was before crash reporting was introduced.
 *
 * Read inside the export rather than at module scope so it reflects the
 * environment the config is evaluated in, not the one at require time.
 */
const crashReportingEnabled = () => Boolean(process.env.EXPO_PUBLIC_SENTRY_DSN);

/**
 * Where the build uploads its source maps, so a crash names our file and line
 * instead of a position in the bundle. The organization and project names are
 * not secret (`SENTRY_ORG` / `SENTRY_PROJECT` in `eas.json`). The upload token
 * is: it lives only on EAS as `SENTRY_AUTH_TOKEN` and is never read here, since
 * anything in this file is written into the app.
 *
 * A missing or expired token, or Sentry being down, must not fail a release:
 * `SENTRY_ALLOW_FAILURE` in `eas.json` lets the upload step fail and the build
 * carry on. That build's crashes still arrive, only harder to read.
 */
const sentryPlugin = () => [
  '@sentry/react-native',
  {
    url: 'https://sentry.io/',
    ...(process.env.SENTRY_ORG ? { organization: process.env.SENTRY_ORG } : {}),
    ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
  },
];

/**
 * The preview variant: a second copy of the app, installed beside the Play
 * Store one to test a build on the same phone.
 *
 * Android refuses to install an APK over an app signed with a different key,
 * and Play re-signs its copy, so a same-package test APK only goes on after
 * uninstalling the Play one — which drops the phone out of closed testing. A
 * different package is a different app: both install side by side, each with
 * its own data and sign-in.
 *
 * It gets its own URL schemes too. Google's Android sign-in returns to a scheme
 * named after the package (`app/auth.tsx` reads it from here), and if both apps
 * registered `com.finnri.app` the Play copy's sign-in could come back into this
 * one. The finnri.app invite App Link is dropped for the same reason, so
 * invites keep opening the Play copy.
 *
 * Set by the `preview` profile in `eas.json`. Unset everywhere else, so the
 * production build is exactly `app.json`.
 */
const isPreviewVariant = () => process.env.APP_VARIANT === 'preview';
const PREVIEW_PACKAGE = 'com.finnri.app.preview';

/**
 * Firebase's Android config, which Expo needs before it can hand the app a push
 * token. Without it `getExpoPushTokenAsync` throws on Android, no phone is ever
 * registered, and no push is ever delivered — which is how pushes went missing
 * on every Android build until this was noticed.
 *
 * EAS supplies it as a file environment variable (`GOOGLE_SERVICES_JSON`,
 * type "file"), so the file itself never needs to live in git; a local build
 * picks up `./google-services.json` if it is there. One file covers both the
 * Play package and the preview one, as long as Firebase has an Android app
 * registered for each. With neither, the build is exactly what it was before.
 */
const googleServicesFile = () => {
  if (process.env.GOOGLE_SERVICES_JSON) return process.env.GOOGLE_SERVICES_JSON;
  // Expo evaluates this file from the project root.
  const local = path.join(process.cwd(), 'google-services.json');
  return fs.existsSync(local) ? './google-services.json' : undefined;
};

const withPushConfig = (config) => {
  const file = googleServicesFile();
  return file ? { ...config, android: { ...config.android, googleServicesFile: file } } : config;
};

const withVariant = (config) =>
  isPreviewVariant()
    ? {
        ...config,
        name: 'Finnri Preview',
        scheme: ['finnri-preview', PREVIEW_PACKAGE],
        android: { ...config.android, package: PREVIEW_PACKAGE, intentFilters: [] },
      }
    : config;

/**
 * Which build this is, as "What's new" counts builds.
 *
 * The after-update sheet and the update card both work by versionCode: notes
 * for 15 are shown once a phone has 15. Production gets its number from EAS
 * (`autoIncrement`, recorded in `app.json` afterwards). The preview profile
 * has no counter of its own, so before this every staging APK reused the last
 * Play number: a phone that had seen 14's notes saw nothing new on the next
 * staging build, and the card could never tell one staging build from another.
 *
 * A preview build is now numbered after the newest notes it carries — the
 * release it is staging — and never below the last Play build. The version
 * name follows the notes too ("1.3"), so About, Play and the notes agree.
 */
const withReleaseVersion = (config) => {
  const notes = readReleaseNotesIndex();
  const recorded = config.android?.versionCode ?? 0;
  const versionCode = isPreviewVariant() ? Math.max(recorded, notes[0]?.versionCode ?? 0) : recorded;
  const named = notes.find((release) => release.versionCode === versionCode);
  return {
    ...config,
    version: named ? named.versionName : config.version,
    android: { ...config.android, versionCode },
  };
};

/**
 * Updates without a Play review (MOB-1, `expo-updates`).
 *
 * The app starts from the copy it already has and never waits for the network:
 * with `fallbackToCacheTimeout: 0` a slow or failed check changes nothing. A
 * new update downloads in the background and runs from the next cold start.
 *
 * Who gets an update is decided twice. The channel (`eas.json`) keeps staging
 * and production apart. The runtime version keeps JavaScript off a build whose
 * native code it wasn't written for (a number in `native-runtime.json` that a
 * test makes someone raise whenever the native side changes) and off an older
 * release (the version name of the newest notes).
 */
const withAppUpdates = (config) => ({
  ...config,
  runtimeVersion: updateRuntimeVersion(),
  updates: {
    url: `https://u.expo.dev/${config.extra.eas.projectId}`,
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
  },
});

module.exports = ({ config }) => ({
  ...withVariant(withPushConfig(withAppUpdates(withReleaseVersion(config)))),
  // Which users a crash came from: Finnri Preview's testers or the Play app's.
  extra: { ...config.extra, releaseEnv: isPreviewVariant() ? 'staging' : 'production' },
  plugins: [
    ...config.plugins,
    ...(crashReportingEnabled() ? [sentryPlugin()] : []),
    [
      'expo-build-properties',
      {
        android: isPlayStoreBundle
          ? { useLegacyPackaging: false, enableBundleCompression: false }
          : {
              // One ABI instead of four. `x86`/`x86_64` are emulator-only and
              // every 64-bit handset runs `arm64-v8a`; building for an x86
              // emulator means building the `production` profile or adding the
              // ABI back here.
              buildArchs: ['arm64-v8a'],
              // Compress the native libraries. Larger on disk once installed,
              // much smaller to send.
              useLegacyPackaging: true,
              // Compress the JS bundle. Costs some cold-start time, because a
              // compressed bundle is extracted where an uncompressed one is
              // mapped straight into memory. Flip to `false` to trade the
              // ~3.5MB back for the startup.
              enableBundleCompression: true,
            },
      },
    ],
  ],
});

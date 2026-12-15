const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Turn on R8's optimisation pass for release builds.
 *
 * The React Native template points release builds at
 * `proguard-android.txt`, and that file contains `-dontoptimize`. R8 then
 * shrinks and renames code but never optimises it, so Play Console flags the
 * app ("Improve your app's memory and performance with R8 optimization").
 * `proguard-android-optimize.txt` is the same set of defaults without
 * `-dontoptimize`.
 *
 * Minification itself is switched on by `expo-build-properties`
 * (`enableMinifyInReleaseBuilds` in app.json), along with the keep rules for
 * Finnri's own native code. Resource shrinking stays off on purpose: React
 * Native looks up bundled images by name, which the shrinker can't see.
 */
const LEGACY = 'getDefaultProguardFile("proguard-android.txt")';
const OPTIMIZE = 'getDefaultProguardFile("proguard-android-optimize.txt")';

const useOptimizingDefaults = (gradle) => {
  if (gradle.includes(OPTIMIZE)) return gradle;
  if (!gradle.includes(LEGACY)) {
    // Fail loudly: if the template changes, a silent no-op would ship
    // release builds with the optimiser still off.
    throw new Error(
      'withR8FullOptimization: app/build.gradle no longer contains ' +
        `${LEGACY}. Check the release proguardFiles line and update this plugin.`,
    );
  }
  return gradle.split(LEGACY).join(OPTIMIZE);
};

const withR8FullOptimization = (config) =>
  withAppBuildGradle(config, (nextConfig) => {
    if (nextConfig.modResults.language !== 'groovy') {
      throw new Error('withR8FullOptimization: expected a Groovy app/build.gradle.');
    }
    nextConfig.modResults.contents = useOptimizingDefaults(nextConfig.modResults.contents);
    return nextConfig;
  });

module.exports = withR8FullOptimization;
module.exports.useOptimizingDefaults = useOptimizingDefaults;

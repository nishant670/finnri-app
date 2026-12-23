const os = require('os');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

if (typeof os.availableParallelism !== 'function') {
  os.availableParallelism = () => os.cpus()?.length ?? 1;
}

// Ties a bundle to its source map, so Sentry can name our file and line. Only
// with crash reporting on; without a DSN the bundle is exactly Expo's.
const config = process.env.EXPO_PUBLIC_SENTRY_DSN
  ? require('@sentry/react-native/metro').getSentryExpoConfig(__dirname)
  : getDefaultConfig(__dirname);

module.exports = withNativeWind(config, { input: './global.css' });

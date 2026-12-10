const { withMainActivity } = require('expo/config-plugins');
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

// A link that starts the app opens once (app/+native-intent.ts holds it until the
// splash and any PIN screen are passed). Android keeps that link as the task's
// intent, though, and hands it back whenever the activity is recreated: after
// the OS kills the backgrounded process, or when the app is reopened from
// Recents. React Native's getInitialURL reads it again each time, so an invite
// opened yesterday would open again on every restore. A restored or
// from-history launch is not somebody tapping a link, so its data is dropped
// before React Native reads it.
const GUARD = [
  '    if (savedInstanceState != null ||',
  '      (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {',
  '      intent.data = null',
  '    }',
].join('\n');

const withStaleLaunchLinkGuard = (config) =>
  withMainActivity(config, (nextConfig) => {
    if (nextConfig.modResults.language !== 'kt') {
      throw new Error('withStaleLaunchLinkGuard expects a Kotlin MainActivity');
    }
    const merged = mergeContents({
      tag: 'finnri-stale-launch-link',
      src: nextConfig.modResults.contents,
      newSrc: GUARD,
      anchor: /super\.onCreate\(/,
      offset: 0,
      comment: '//',
    });
    if (!merged.contents.includes('@generated begin finnri-stale-launch-link')) {
      throw new Error('withStaleLaunchLinkGuard could not find super.onCreate in MainActivity');
    }
    nextConfig.modResults.contents = merged.contents;
    return nextConfig;
  });

module.exports = withStaleLaunchLinkGuard;

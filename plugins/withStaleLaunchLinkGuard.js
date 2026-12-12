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
//
// The other half: a link tapped while the activity is being restored (the
// process was killed in the background) arrives through onNewIntent before
// React Native is ready, and is dropped there. Android does not make it the
// activity's intent by itself, so getInitialURL would read the (now emptied)
// restored intent and the tapped link would be lost. setIntent keeps it, so
// getInitialURL returns it once JS starts. A link while JS is running still
// arrives as a URL event, as before.
const GUARD = [
  '    if (savedInstanceState != null ||',
  '      (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {',
  '      intent.data = null',
  '    }',
].join('\n');

const NEW_INTENT = [
  '  override fun onNewIntent(intent: android.content.Intent) {',
  '    super.onNewIntent(intent)',
  '    setIntent(intent)',
  '  }',
  '',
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
    const withNewIntent = mergeContents({
      tag: 'finnri-keep-new-intent',
      src: merged.contents,
      newSrc: NEW_INTENT,
      anchor: /override fun getMainComponentName\(/,
      offset: 0,
      comment: '//',
    });
    if (!withNewIntent.contents.includes('@generated begin finnri-keep-new-intent')) {
      throw new Error('withStaleLaunchLinkGuard could not find getMainComponentName in MainActivity');
    }
    if ((withNewIntent.contents.match(/fun onNewIntent\(/g) || []).length !== 1) {
      throw new Error('withStaleLaunchLinkGuard found a second onNewIntent in MainActivity');
    }
    nextConfig.modResults.contents = withNewIntent.contents;
    return nextConfig;
  });

module.exports = withStaleLaunchLinkGuard;

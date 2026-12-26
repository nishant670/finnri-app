/**
 * Publishes an update that reaches phones without a Play review.
 *
 *   npm run update:publish -- --channel preview --message "Fix the split total"
 *   npm run update:publish -- --channel production --message "…" --rollout 10 --owner-approved
 *   add --dry-run to build and check the bundle without publishing
 *
 * `eas update` alone is not safe here: it doesn't read the `env` in `eas.json`,
 * so an update could reach Play users with the wrong server address in it. This
 * builds the bundle with that profile's settings, looks inside it, and only
 * then uploads. Runbook: finnri/docs/OTA_UPDATES_RUNBOOK.md (local, not in git).
 */
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { nativeFingerprint, readRecord } = require('./native-fingerprint');
const { updateRuntimeVersion } = require('./release-notes-index');

const ROOT = path.join(__dirname, '..');
const OUTPUT = 'dist-update';
/** Where each channel's code must come from. */
const SOURCE_BRANCH = { preview: 'testing/receipts-and-statements', production: 'master' };

class Refused extends Error {}

const parseArgs = (argv) => {
  const value = (name) => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 ? undefined : argv[at + 1];
  };
  const rollout = value('rollout');
  const args = {
    channel: value('channel'),
    message: value('message'),
    rollout: rollout === undefined ? undefined : Number(rollout),
    ownerApproved: argv.includes('--owner-approved'),
    dryRun: argv.includes('--dry-run'),
  };
  if (!Object.hasOwn(SOURCE_BRANCH, args.channel ?? ''))
    throw new Refused('Say --channel preview or --channel production.');
  if (!args.message || args.message.startsWith('--'))
    throw new Refused('Say what changed: --message "…".');
  if (
    args.rollout !== undefined &&
    !(Number.isInteger(args.rollout) && args.rollout >= 1 && args.rollout <= 100)
  ) {
    throw new Refused('--rollout is a whole percentage from 1 to 100.');
  }
  if (args.channel === 'production' && !args.dryRun && !args.ownerApproved) {
    throw new Refused(
      "This reaches everyone on the Play app. It needs the owner's yes first, then --owner-approved."
    );
  }
  if (args.channel === 'production' && !args.dryRun && args.rollout === undefined) {
    throw new Refused('Say how many get it first: --rollout 10 is the usual start.');
  }
  return args;
};

/**
 * The environment EAS would have built this profile in. Public settings left
 * over in the shell are dropped, so staging can't leak into production.
 */
const profileEnv = (profile, base = process.env) => {
  const { build } = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  const kept = Object.fromEntries(
    Object.entries(base).filter(([key]) => !key.startsWith('EXPO_PUBLIC_') && key !== 'APP_VARIANT')
  );
  return { ...kept, ...build[profile].env, EAS_BUILD_PROFILE: profile, EXPO_NO_DOTENV: '1' };
};

/** The bundle must talk to this channel's server, and to no other. */
const checkBundle = (contents, channel) => {
  const { build } = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  const own = build[channel].env.EXPO_PUBLIC_API_URL;
  const other = build[channel === 'production' ? 'preview' : 'production'].env.EXPO_PUBLIC_API_URL;
  if (!contents.includes(own))
    throw new Refused(`The bundle doesn't contain ${own}. Not published.`);
  if (contents.includes(other))
    throw new Refused(`The bundle contains ${other}, the other server. Not published.`);
};

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

const checkSource = (channel) => {
  if (git('status', '--porcelain'))
    throw new Refused('There are uncommitted changes. Publish only what is in git.');
  const branch = SOURCE_BRANCH[channel];
  git('fetch', '--quiet', 'origin', branch);
  if (git('rev-parse', 'HEAD') !== git('rev-parse', `origin/${branch}`)) {
    throw new Refused(
      `Check out the latest origin/${branch} first: ${channel} updates come from there.`
    );
  }
  const { fingerprint } = readRecord();
  if (nativeFingerprint() !== fingerprint) {
    throw new Refused(
      'The native side changed since the last build. This needs a Play release, not an update.'
    );
  }
  return updateRuntimeVersion();
};

const run = (command, args, env) => {
  const { status } = spawnSync(command, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (status !== 0) throw new Refused(`${command} ${args[0]} failed. Nothing more was done.`);
};

const main = () => {
  const args = parseArgs(process.argv.slice(2));
  const runtimeVersion = checkSource(args.channel);
  const env = profileEnv(args.channel);

  fs.rmSync(path.join(ROOT, OUTPUT), { recursive: true, force: true });
  run(
    'npx',
    ['expo', 'export', '--platform', 'android', '--source-maps', '--clear', '--output-dir', OUTPUT],
    env
  );
  const bundles = path.join(ROOT, OUTPUT, '_expo/static/js/android');
  const contents = fs
    .readdirSync(bundles)
    .filter((name) => !name.endsWith('.map'))
    .map((name) => fs.readFileSync(path.join(bundles, name), 'latin1'))
    .join('\n');
  checkBundle(contents, args.channel);
  console.log(
    `\nBundle checked: ${args.channel}, runtime ${runtimeVersion}, commit ${git('rev-parse', '--short', 'HEAD')}.`
  );
  if (args.dryRun) {
    console.log('Dry run: nothing was published.');
    return;
  }

  run(
    'npx',
    [
      'eas-cli@latest',
      'update',
      '--channel',
      args.channel,
      '--environment',
      args.channel,
      '--platform',
      'android',
      '--message',
      args.message,
      '--input-dir',
      OUTPUT,
      '--skip-bundler',
      ...(args.rollout ? ['--rollout-percentage', String(args.rollout)] : []),
      '--non-interactive',
    ],
    env
  );
  if (env.EXPO_PUBLIC_SENTRY_DSN && env.SENTRY_AUTH_TOKEN) {
    // Only makes crash reports readable: the update is already out.
    spawnSync('npx', ['sentry-expo-upload-sourcemaps', OUTPUT], {
      cwd: ROOT,
      env,
      stdio: 'inherit',
    });
  }
};

module.exports = { Refused, checkBundle, parseArgs, profileEnv };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  }
}

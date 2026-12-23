/**
 * Has the native side of the app changed since `runtimeVersion` was last raised?
 *
 * An update carries JavaScript only. If that JavaScript calls a native module
 * the installed build doesn't have, the app crashes. `native-runtime.json`
 * holds the number builds and updates are matched on, and a fingerprint of
 * everything native at the time. `__tests__/nativeRuntime.test.ts` fails when
 * the two disagree, so a native change can't keep the old number by accident.
 *
 *   npm run native:record              raise the number (a native change)
 *   npm run native:record -- --same    keep it: only while no build with this
 *                                      number has been given to anyone
 *
 * It leans towards asking too often: a comment in `app.config.js` counts. A
 * number raised for nothing only means older builds wait for Play.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RECORD = path.join(ROOT, 'native-runtime.json');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const filesUnder = (dir) =>
  fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return entry.name === 'build' ? [] : filesUnder(relative);
      return entry.name === '.DS_Store' ? [] : [relative];
    })
    .sort();

/** `app.json` without what changes on every release. */
const nativeAppConfig = () => {
  const { expo } = JSON.parse(read('app.json'));
  const { version, extra, android, ...rest } = expo;
  const { versionCode, ...androidRest } = android;
  return { ...rest, android: androidRest };
};

/** Installed packages that bring native code, at their locked versions. */
const nativePackages = () => {
  const { packages } = JSON.parse(read('package-lock.json'));
  return Object.entries(packages)
    .filter(([location, info]) => {
      if (!location || info.dev || info.optional) return false;
      const dir = path.join(ROOT, location);
      return ['android', 'ios', 'expo-module.config.json'].some((name) =>
        fs.existsSync(path.join(dir, name))
      );
    })
    .map(([location, info]) => `${location}@${info.version}`)
    .sort();
};

const nativeFingerprint = () => {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(nativeAppConfig()));
  hash.update(read('app.config.js'));
  for (const file of [...filesUnder('plugins'), ...filesUnder('modules')]) {
    hash.update(file).update(fs.readFileSync(path.join(ROOT, file)));
  }
  hash.update(nativePackages().join('\n'));
  return hash.digest('hex');
};

const readRecord = () => JSON.parse(fs.readFileSync(RECORD, 'utf8'));

module.exports = { nativeFingerprint, nativePackages, readRecord };

if (require.main === module) {
  const { runtimeVersion, fingerprint } = readRecord();
  const now = nativeFingerprint();
  if (!process.argv.includes('--record')) {
    console.log(
      now === fingerprint
        ? `Native side unchanged (runtime ${runtimeVersion}).`
        : 'Native side changed.'
    );
    process.exitCode = now === fingerprint ? 0 : 1;
  } else if (now === fingerprint) {
    console.log(`Nothing native changed. Runtime stays ${runtimeVersion}.`);
  } else {
    const next = process.argv.includes('--same')
      ? runtimeVersion
      : String(Number(runtimeVersion) + 1);
    fs.writeFileSync(
      RECORD,
      `${JSON.stringify({ runtimeVersion: next, fingerprint: now }, null, 2)}\n`
    );
    console.log(`Runtime ${next}. Commit native-runtime.json.`);
  }
}

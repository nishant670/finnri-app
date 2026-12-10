#!/usr/bin/env node
/**
 * Stops a build that has no "What's new" for the version it will install.
 *
 * Notes are written by hand, one file per release in `lib/whats-new/`. Twice a
 * build went out without them (Play 14, and every staging APK after 1.1), so
 * phones updated and showed nothing new. This runs on EAS before `npm install`
 * (`eas-build-pre-install` in package.json) and can be run first by hand:
 *
 *   npm run release-notes:check -- --profile preview
 *   npm run release-notes:check -- --profile production
 *
 * - production: EAS has already raised `app.json`'s versionCode for this
 *   build, so notes must exist for exactly that number.
 * - preview: the build stages the next Play release, so its newest notes must
 *   be newer than the last Play build recorded in `app.json`.
 * - anything else (development): nothing to check.
 *
 * It also stops a release whose notes never reached production. Notes are
 * bundled in the build, but phones still on an older build read them from the
 * production API, and that copy is published by hand
 * (`npm run release-notes:publish -- --env production`). Play builds 17 and 18
 * shipped without it while staging was published every time, so:
 *
 * - preview and production builds also ask the production API whether the
 *   last Play build's notes are there, and stop if they are not;
 * - `npm run release-notes:check -- --published` checks that the newest notes
 *   in this checkout are there. `.github/workflows/release-notes-published.yml`
 *   runs it every day on the default branch, which only ever holds releases.
 *
 * Publishing before Play has approved a build is safe: a Play build shows the
 * update card only once Play offers the update (`decideUpdate` in
 * lib/app-update.ts).
 *
 * ALLOW_NO_RELEASE_NOTES=1 lets a build through without notes, and
 * ALLOW_UNPUBLISHED_RELEASE_NOTES=1 lets one through with the last release's
 * notes unpublished; both warn.
 * Plain Node only: it runs before dependencies are installed.
 */
/* global __dirname */
const fs = require('fs');
const path = require('path');

const { readReleaseNotesIndex } = require('./release-notes-index');

function readProfile(argv) {
  const index = argv.indexOf('--profile');
  return index >= 0 ? argv[index + 1] : process.env.EAS_BUILD_PROFILE;
}

function checkReleaseNotes({ profile, recorded, notes }) {
  const newest = notes[0];
  if (profile === 'production') {
    if (notes.some((release) => release.versionCode === recorded)) return null;
    return `No notes for versionCode ${recorded}. Add lib/whats-new/<version>.ts with versionCode: ${recorded} and list it in releases.ts.`;
  }
  if (profile === 'preview') {
    if (newest && newest.versionCode > recorded) return null;
    return (
      `This staging build has no notes newer than Play build ${recorded}` +
      `${newest ? ` (newest is ${newest.versionName}, versionCode ${newest.versionCode})` : ''}. ` +
      `Add lib/whats-new/<next version>.ts with versionCode: ${recorded + 1}, or add to it if it exists.`
    );
  }
  return null;
}

const PRODUCTION_API = 'https://api.finnri.app';
const PRODUCTION_TIMEOUT_MS = 10000;

/**
 * The newest Play build before the one being built: the release whose notes
 * should already be on the production API. 0 when there is none to check.
 */
function lastPlayBuild({ profile, recorded, notes }) {
  // EAS has already raised `recorded` to this build's own number.
  if (profile === 'production') return notes.find((release) => release.versionCode < recorded)?.versionCode ?? 0;
  // A staging build: app.json still records the last Play build.
  if (profile === 'preview') return notes.some((release) => release.versionCode === recorded) ? recorded : 0;
  return 0;
}

/**
 * `latest` is the production API's `latest_version_code`. One number is enough:
 * once a newer build's notes are published, nobody is offered an older one.
 */
function checkPublished({ expected, latest, notes }) {
  if (!expected || latest >= expected) return null;
  const release = notes.find((candidate) => candidate.versionCode === expected);
  const name = release ? ` (${release.versionName})` : '';
  return (
    `Play build ${expected}${name} has no notes on the production API (newest there: ${latest || 'none'}), ` +
    `so phones on older builds are offered an update with nothing to read. Publish them: ` +
    `npm run release-notes:publish -- --env production --version ${expected}`
  );
}

/** The production API's newest published build, or null when it can't be asked. */
async function readProductionLatest(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(`${PRODUCTION_API}/v1/app/releases?platform=android`, {
      signal: AbortSignal.timeout(PRODUCTION_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const latest = (await response.json())?.latest_version_code;
    return Number.isInteger(latest) ? latest : null;
  } catch {
    return null;
  }
}

function stop(label, problem, allowVariable) {
  if (process.env[allowVariable] === '1') {
    console.warn(`${label} (allowed through): ${problem}`);
    return;
  }
  console.error(`${label}: ${problem}`);
  process.exit(1);
}

async function main() {
  const argv = process.argv.slice(2);
  const profile = readProfile(argv);
  const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
  const recorded = appJson.expo?.android?.versionCode ?? 0;
  const notes = readReleaseNotesIndex();

  // The daily check: everything this checkout ships must be on production.
  if (argv.includes('--published')) {
    const latest = await readProductionLatest();
    if (latest === null) {
      console.error(`Release notes: ${PRODUCTION_API} gave no answer, so nothing was checked.`);
      process.exit(1);
    }
    const problem = checkPublished({ expected: notes[0]?.versionCode ?? 0, latest, notes });
    if (problem) return stop('Release notes not published', problem, 'ALLOW_UNPUBLISHED_RELEASE_NOTES');
    console.log(`Release notes: production has build ${latest}.`);
    return;
  }

  // Each `stop` ends the run unless its ALLOW_ variable lets it through.
  const missing = checkReleaseNotes({ profile, recorded, notes });
  if (missing) stop('Release notes missing', missing, 'ALLOW_NO_RELEASE_NOTES');

  let unpublished = null;
  const expected = lastPlayBuild({ profile, recorded, notes });
  if (expected) {
    const latest = await readProductionLatest();
    // No answer is not a no: a build should not fail on a network blip. The
    // daily check is what fails when production can't be read.
    if (latest === null) {
      console.warn(`Release notes: could not ask ${PRODUCTION_API} whether build ${expected}'s notes are published.`);
    } else {
      unpublished = checkPublished({ expected, latest, notes });
      if (unpublished) stop('Release notes not published', unpublished, 'ALLOW_UNPUBLISHED_RELEASE_NOTES');
    }
  }
  if (!missing && !unpublished && (profile === 'production' || profile === 'preview')) {
    console.log(`Release notes: ok for ${profile}.`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { checkReleaseNotes, checkPublished, lastPlayBuild, readProductionLatest };

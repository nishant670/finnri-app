import { decideUpdate, NO_PLAY_UPDATE, releaseFromApi, type PendingReleases } from '@/lib/app-update';
import { releaseToApiPayload } from '@/lib/whats-new/api-payload';
import {
  BUNDLED_RELEASES,
  releaseCountChips,
  releaseFingerprint,
  releaseMonthLabel,
  unseenBundledReleases,
} from '@/lib/whats-new/releases';

// Plain Node modules shared with app.config.js and the EAS pre-install hook.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { readReleaseNotesIndex } = require('../scripts/release-notes-index');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkReleaseNotes, checkPublished, lastPlayBuild, readProductionLatest } = require('../scripts/check-release-notes');

const NOW = 1_800_000_000_000;

const pending = (overrides: Partial<PendingReleases> = {}): PendingReleases => ({
  releases: [
    { versionCode: 14, versionName: '1.2', month: '2026-12', headline: 'Newer', items: [] },
    { versionCode: 13, versionName: '1.1', month: '2026-11', headline: 'New', items: [] },
  ],
  latestVersionCode: 14,
  minSupportedVersionCode: 0,
  ...overrides,
});

const playOffers = (versionCode: number) => ({
  ...NO_PLAY_UPDATE,
  available: true,
  availableVersionCode: versionCode,
  flexibleAllowed: true,
  immediateAllowed: true,
});

describe('decideUpdate', () => {
  const base = { build: 12, pending: pending(), dismissed: null, apiOnly: false, now: NOW };

  it('offers the card for the build Play says is ready, with that build’s notes', () => {
    const offer = decideUpdate({ ...base, play: playOffers(13) });
    expect(offer).toMatchObject({ kind: 'card', versionCode: 13 });
    expect(offer.kind === 'card' && offer.release?.versionName).toBe('1.1');
  });

  it('stays quiet when only the API knows about a newer build: Play has to offer it to this install', () => {
    expect(decideUpdate({ ...base, play: NO_PLAY_UPDATE })).toEqual({ kind: 'none' });
  });

  it('lets the Preview variant show the card from the API alone, so it can be tried without Play', () => {
    expect(decideUpdate({ ...base, play: NO_PLAY_UPDATE, apiOnly: true })).toMatchObject({
      kind: 'card',
      versionCode: 14,
    });
  });

  it('keeps a hidden card hidden for that version until the snooze ends', () => {
    const dismissed = { versionCode: 13, until: NOW + 1000 };
    expect(decideUpdate({ ...base, play: playOffers(13), dismissed })).toEqual({ kind: 'none' });
    expect(decideUpdate({ ...base, play: playOffers(13), dismissed, now: NOW + 2000 }).kind).toBe('card');
  });

  it('brings the card straight back for an even newer build', () => {
    const dismissed = { versionCode: 13, until: NOW + 1000 };
    expect(decideUpdate({ ...base, play: playOffers(14), dismissed })).toMatchObject({ kind: 'card', versionCode: 14 });
  });

  it('does not block the app when Play has nothing to update to', () => {
    const floor = pending({ minSupportedVersionCode: 13 });
    expect(decideUpdate({ ...base, play: NO_PLAY_UPDATE, pending: floor })).toEqual({ kind: 'none' });
    // Staged rollout: Play offers 13, but the floor is already 14.
    const ahead = pending({ minSupportedVersionCode: 14 });
    expect(decideUpdate({ ...base, play: playOffers(13), pending: ahead }).kind).toBe('card');
  });

  it('never names notes for a build other than the one on offer', () => {
    const offer = decideUpdate({ ...base, build: 12, play: playOffers(13), pending: pending({ releases: [{ versionCode: 14, versionName: '1.2', month: '2026-12', headline: 'Newer', items: [] }] }) });
    expect(offer).toMatchObject({ kind: 'card', versionCode: 13, release: null });
  });

  it('requires the update when Play offers a build at or past the minimum', () => {
    const offer = decideUpdate({ ...base, play: playOffers(14), pending: pending({ minSupportedVersionCode: 13 }) });
    // Named after the release that carries the fix, not the newest one.
    expect(offer).toMatchObject({ kind: 'required', versionCode: 13 });
    expect(offer.kind === 'required' && offer.release?.versionName).toBe('1.1');
  });

  it('never requires an update of a build already at the minimum', () => {
    const offer = decideUpdate({ ...base, build: 13, play: NO_PLAY_UPDATE, pending: pending({ minSupportedVersionCode: 13 }) });
    expect(offer.kind).not.toBe('required');
  });

  it('shows the card for a finished download even after it was hidden, so Restart is reachable', () => {
    const dismissed = { versionCode: 13, until: NOW + 1000 };
    const offer = decideUpdate({ ...base, play: { ...playOffers(13), status: 'downloaded' }, dismissed });
    expect(offer.kind).toBe('card');
  });
});

describe('releaseFromApi', () => {
  it('keeps the text and drops kinds this build cannot draw', () => {
    const release = releaseFromApi({
      version_code: 13,
      version_name: '1.1',
      headline: 'New',
      published_at: '2026-11-20T10:00:00Z',
      items: [
        { kind: 'fix', title: 'Mic', body: '', problem: 'It broke', fix: 'It works' },
        { kind: 'poster' as never, title: 'Unknown' },
      ],
    });
    expect(release.month).toBe('2026-11');
    expect(release.items).toEqual([{ kind: 'fix', title: 'Mic', body: undefined, problem: 'It broke', fix: 'It works' }]);
  });
});

describe('bundled notes', () => {
  it('lists releases newest first with unique build numbers', () => {
    const codes = BUNDLED_RELEASES.map((release) => release.versionCode);
    expect([...codes].sort((a, b) => b - a)).toEqual(codes);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keeps every release to six cards, each fix saying both halves', () => {
    for (const release of BUNDLED_RELEASES) {
      expect(release.items.length).toBeLessThanOrEqual(6);
      for (const item of release.items.filter((candidate) => candidate.kind === 'fix')) {
        expect(item.problem && item.fix).toBeTruthy();
      }
    }
  });

  it('finds the releases installed since the last one seen, no newer than this build', () => {
    const [latest] = BUNDLED_RELEASES;
    const seen = (build: number, fingerprint: string | null = null) => ({ build, fingerprint });
    expect(unseenBundledReleases(seen(0), latest.versionCode)).toContain(latest);
    expect(unseenBundledReleases(seen(latest.versionCode), latest.versionCode)).toEqual([]);
    expect(unseenBundledReleases(seen(0), latest.versionCode - 1)).not.toContain(latest);
  });

  it('shows a staging build’s notes again once their words change, never a Play build’s unchanged ones', () => {
    const [latest] = BUNDLED_RELEASES;
    const now = { build: latest.versionCode, fingerprint: releaseFingerprint(latest) };
    expect(unseenBundledReleases(now, latest.versionCode)).toEqual([]);
    expect(unseenBundledReleases({ ...now, fingerprint: 'older-words' }, latest.versionCode)).toEqual([latest]);
    // Phones that stored only a number (before fingerprints) count it as seen.
    expect(unseenBundledReleases({ ...now, fingerprint: null }, latest.versionCode)).toEqual([]);
  });

  it('fingerprints the words, so any edit to a card changes it', () => {
    const [latest] = BUNDLED_RELEASES;
    const edited = { ...latest, items: [...latest.items, { kind: 'improved' as const, title: 'One more' }] };
    expect(releaseFingerprint(edited)).not.toBe(releaseFingerprint(latest));
    expect(releaseFingerprint({ ...latest })).toBe(releaseFingerprint(latest));
  });

  it('agrees with the plain-text index app.config.js numbers preview builds from', () => {
    expect(readReleaseNotesIndex().map((entry: { versionCode: number; versionName: string }) => [entry.versionCode, entry.versionName])).toEqual(
      BUNDLED_RELEASES.map((release) => [release.versionCode, release.versionName])
    );
  });

  it('counts cards for the hero in card order', () => {
    expect(
      releaseCountChips({
        items: [
          { kind: 'fix', title: 'a', problem: 'p', fix: 'f' },
          { kind: 'new', title: 'b' },
          { kind: 'new', title: 'c' },
          { kind: 'ui', title: 'd' },
        ],
      }).map((chip) => chip.label)
    ).toEqual(['2 new', '1 new look', '1 fixed']);
  });

  it('names the month in words', () => {
    expect(releaseMonthLabel('2026-11')).toMatch(/November 2026/);
    expect(releaseMonthLabel('')).toBe('');
  });
});

describe('checkReleaseNotes (EAS pre-install)', () => {
  const notes = [
    { file: '1.3.ts', versionCode: 15, versionName: '1.3' },
    { file: '1.2.ts', versionCode: 14, versionName: '1.2' },
  ];

  it('lets a staging build through only with notes newer than the last Play build', () => {
    expect(checkReleaseNotes({ profile: 'preview', recorded: 14, notes })).toBeNull();
    expect(checkReleaseNotes({ profile: 'preview', recorded: 15, notes })).toMatch(/versionCode: 16/);
    expect(checkReleaseNotes({ profile: 'preview', recorded: 14, notes: [] })).toMatch(/versionCode: 15/);
  });

  it('needs notes for exactly the number EAS gave a Play build', () => {
    expect(checkReleaseNotes({ profile: 'production', recorded: 15, notes })).toBeNull();
    expect(checkReleaseNotes({ profile: 'production', recorded: 16, notes })).toMatch(/versionCode: 16/);
  });

  it('leaves development builds alone', () => {
    expect(checkReleaseNotes({ profile: 'development', recorded: 99, notes: [] })).toBeNull();
    expect(checkReleaseNotes({ profile: undefined, recorded: 99, notes: [] })).toBeNull();
  });
});

describe('published release notes (production API)', () => {
  const notes = [
    { file: '1.7.ts', versionCode: 19, versionName: '1.7' },
    { file: '1.6.ts', versionCode: 18, versionName: '1.6' },
    { file: '1.5.ts', versionCode: 17, versionName: '1.5' },
  ];

  it('checks the last Play build: app.json’s on staging, the one before this build on Play', () => {
    expect(lastPlayBuild({ profile: 'preview', recorded: 18, notes })).toBe(18);
    expect(lastPlayBuild({ profile: 'production', recorded: 19, notes })).toBe(18);
    // A gap in the numbers: the newest notes below this build.
    expect(lastPlayBuild({ profile: 'production', recorded: 21, notes })).toBe(19);
  });

  it('has nothing to check for a first release, old builds without notes, or development', () => {
    expect(lastPlayBuild({ profile: 'production', recorded: 17, notes })).toBe(0);
    expect(lastPlayBuild({ profile: 'preview', recorded: 12, notes })).toBe(0);
    expect(lastPlayBuild({ profile: 'development', recorded: 18, notes })).toBe(0);
    expect(lastPlayBuild({ profile: undefined, recorded: 18, notes })).toBe(0);
  });

  it('stops when production is behind, naming the build and the command', () => {
    // What happened: builds 17 and 18 shipped while production stayed on 16.
    const problem = checkPublished({ expected: 18, latest: 16, notes });
    expect(problem).toMatch(/Play build 18 \(1\.6\)/);
    expect(problem).toMatch(/newest there: 16/);
    expect(problem).toMatch(/--env production --version 18/);
    expect(checkPublished({ expected: 18, latest: 0, notes })).toMatch(/newest there: none/);
  });

  it('passes when production has that build or a newer one, or there is nothing to check', () => {
    expect(checkPublished({ expected: 18, latest: 18, notes })).toBeNull();
    expect(checkPublished({ expected: 18, latest: 19, notes })).toBeNull();
    expect(checkPublished({ expected: 0, latest: 0, notes })).toBeNull();
  });

  it('reads the newest published build, and answers null when it cannot', async () => {
    const answers = (body: unknown, ok = true) => async () => ({ ok, json: async () => body });
    expect(await readProductionLatest(answers({ latest_version_code: 16, releases: [] }))).toBe(16);
    expect(await readProductionLatest(answers({ latest_version_code: 0 }))).toBe(0);
    expect(await readProductionLatest(answers({ error: 'down' }, false))).toBeNull();
    expect(await readProductionLatest(answers({}))).toBeNull();
    expect(await readProductionLatest(async () => { throw new Error('offline'); })).toBeNull();
    expect(await readProductionLatest(null)).toBeNull();
  });
});

describe('releaseToApiPayload', () => {
  it('sends text and Try it links, never previews', () => {
    const payload = releaseToApiPayload(
      {
        versionCode: 13,
        versionName: '1.1',
        month: '2026-11',
        headline: 'New',
        items: [
          { kind: 'new', title: 'Events', body: 'Occasions.', preview: 'wallets', link: '/accounts/manage' },
          { kind: 'improved', title: 'Faster', link: '/accounts/manage' },
        ],
      },
      false
    );
    expect(payload.items[0]).toEqual({
      kind: 'new',
      title: 'Events',
      body: 'Occasions.',
      problem: '',
      fix: '',
      deep_link: '/accounts/manage',
    });
    expect(payload.items[1].deep_link).toBe('');
    expect(JSON.stringify(payload)).not.toContain('preview');
  });
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const b = require(path.join(__dirname, '..', '..', 'ui', 'widgets', 'backup', 'backup-status.js'));

test('dupList extracts the backup array from various response shapes', () => {
  assert.deepEqual(b.dupList([1, 2]), [1, 2]);
  assert.deepEqual(b.dupList({ Items: [1] }), [1]);
  assert.deepEqual(b.dupList({ Data: [2] }), [2]);
  assert.deepEqual(b.dupList({ backups: [3] }), [3]);
  assert.deepEqual(b.dupList({ Backups: [4] }), [4]);
  assert.deepEqual(b.dupList({ other: 1 }), []);
  assert.deepEqual(b.dupList(null), []);
});

test('dupCore/dupId/dupName/dupMeta/dupSchedule read across casing variants', () => {
  assert.deepEqual(b.dupCore({ Backup: { ID: '1' } }), { ID: '1' });
  assert.deepEqual(b.dupCore({ backup: { id: '2' } }), { id: '2' });
  assert.deepEqual(b.dupCore(null), {});
  assert.equal(b.dupId({ Backup: { Id: 7 } }), '7');
  assert.equal(b.dupId({}), '');
  assert.equal(b.dupName({ Backup: { Name: 'Nightly' } }), 'Nightly');
  assert.equal(b.dupName({ Backup: { ID: '3' } }), 'Job 3');
  assert.equal(b.dupName({}), 'Backup');
  assert.deepEqual(b.dupMeta({ Backup: { Metadata: { a: 1 } } }), { a: 1 });
  assert.deepEqual(b.dupMeta({}), {});
  assert.equal(b.dupSchedule({ Schedule: 'daily' }), 'daily');
  assert.equal(b.dupSchedule({}), null);
});

test('dupParseDate handles compact, ISO, empty and invalid dates', () => {
  assert.equal(b.dupParseDate('20240115T133000Z'), Date.UTC(2024, 0, 15, 13, 30, 0));
  assert.equal(b.dupParseDate('20240115T133000'), Date.UTC(2024, 0, 15, 13, 30, 0));
  assert.equal(b.dupParseDate('20240115T153000+02:00'), Date.UTC(2024, 0, 15, 13, 30, 0));
  assert.equal(b.dupParseDate('2024-01-15T13:30:00Z'), Date.UTC(2024, 0, 15, 13, 30, 0));
  assert.equal(b.dupParseDate('20241315T133000Z'), 0);
  assert.equal(b.dupParseDate(''), 0);
  assert.equal(b.dupParseDate('not a date'), 0);
});

/* Shapes from Duplicati: ActiveTask is (task id, backup id) per ServerStatus.cs.
   Runner.cs writes the metadata dates with SerializeDateTime. */
const dupJob = (id, meta, operationType = 'Backup') => ({
  Backup: { ID: id, Name: `Job ${id}`, OperationType: operationType, Metadata: meta },
  Schedule: null,
});

test('dupDeriveStatus marks the job named by the backup id of the active task as running', () => {
  const state = { ActiveTask: { Item1: 2, Item2: '5' }, ProposedSchedule: [] };
  assert.equal(b.dupDeriveStatus(dupJob('5', { LastBackupFinished: '20261101T020000Z' }), state), 'running');
  assert.equal(b.dupDeriveStatus(dupJob('2', { LastBackupFinished: '20261101T020000Z' }), state), 'healthy');
});

test('dupDeriveStatus reads errors per job, not from the server-wide flags', () => {
  const state = { ActiveTask: null, ProposedSchedule: [], HasError: true, HasWarning: true };
  const failed = dupJob('1', { LastBackupFinished: '20261101T020000Z', LastErrorDate: '20261102T020000Z' });
  const fixed = dupJob('2', { LastBackupFinished: '20261103T020000Z', LastErrorDate: '20261102T020000Z' });
  const never = dupJob('3', { LastErrorDate: '20261102T020000Z' });
  const same = dupJob('4', { LastBackupFinished: '20261102T020000Z', LastErrorDate: '20261102T020000Z' });
  assert.equal(b.dupDeriveStatus(failed, state), 'error');
  assert.equal(b.dupDeriveStatus(fixed, state), 'healthy');
  assert.equal(b.dupDeriveStatus(never, state), 'error');
  assert.equal(b.dupDeriveStatus(same, state), 'error');
  assert.equal(b.dupDeriveStatus(dupJob('5', { LastBackupFinished: '20261101T020000Z' }), state), 'healthy');
});

test('dupDeriveStatus reads the run keys that match the job operation type', () => {
  const state = { ActiveTask: null, ProposedSchedule: [] };
  const err = '20261102T020000Z';
  assert.equal(
    b.dupDeriveStatus(dupJob('1', { LastSyncFinished: '20261103T020000Z', LastErrorDate: err }, 'Sync'), state),
    'healthy',
  );
  assert.equal(
    b.dupDeriveStatus(dupJob('1', { LastBackupFinished: '20261103T020000Z', LastErrorDate: err }, 'Sync'), state),
    'error',
  );
  assert.equal(
    b.dupDeriveStatus(dupJob('1', { LastBackupDate: '20261103T020000Z', LastErrorDate: err }), state),
    'healthy',
  );
  assert.equal(
    b.dupDeriveStatus(dupJob('1', { LastBackupDate: '20261103T020000Z', LastErrorDate: err }, 'Sync'), state),
    'error',
  );
});

test('dupDeriveStatus resolves running, error, missed and healthy in priority order', () => {
  const failed = dupJob('1', { LastBackupFinished: '20200101T000000Z', LastErrorDate: '20200102T000000Z' });
  const ok = dupJob('1', { LastBackupFinished: '20200101T000000Z' });
  const due = [{ Item1: '1', Item2: '2020-06-01T00:00:00Z' }];
  assert.equal(b.dupDeriveStatus(failed, { ActiveTask: { Item1: 9, Item2: '1' }, ProposedSchedule: due }), 'running');
  assert.equal(b.dupDeriveStatus(failed, { ProposedSchedule: due }), 'error');
  assert.equal(b.dupDeriveStatus(ok, { ProposedSchedule: due }), 'missed');
  assert.equal(b.dupDeriveStatus(ok, {}), 'healthy');
});

test('dupDeriveStatus is not missed when the last backup is newer than the scheduled run', () => {
  const job = dupJob('1', { LastBackupFinished: '20251231T000000Z' });
  assert.equal(
    b.dupDeriveStatus(job, { ProposedSchedule: [{ Item1: '1', Item2: '2020-06-01T00:00:00Z' }] }),
    'healthy',
  );
});

test('kopiaDeriveStatus resolves its status chain', () => {
  assert.equal(b.kopiaDeriveStatus({ status: 'UPLOADING' }), 'running');
  assert.equal(b.kopiaDeriveStatus({ status: 'running' }), 'running');
  assert.equal(b.kopiaDeriveStatus({ status: 'PAUSED' }), 'warning');
  assert.equal(b.kopiaDeriveStatus({ status: 'IDLE' }), 'warning'); // no snapshot
  assert.equal(b.kopiaDeriveStatus({ status: 'IDLE', lastSnapshot: { stats: { errorCount: 2 } } }), 'error');
  const stale = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  assert.equal(b.kopiaDeriveStatus({ status: 'IDLE', lastSnapshot: { endTime: stale } }), 'warning');
  const fresh = new Date(Date.now() - 60 * 1000).toISOString();
  assert.equal(
    b.kopiaDeriveStatus({ status: 'IDLE', lastSnapshot: { endTime: fresh, stats: { errorCount: 0 } } }),
    'healthy',
  );
});

test('kopiaSourceId composes host, user and path', () => {
  assert.equal(b.kopiaSourceId({ host: 'nas', userName: 'root', path: '/data' }), 'nas@root:/data');
});

test('pbsGroupId round-trips through pbsParseGroupId, with and without a namespace', () => {
  const g = { 'backup-type': 'vm', 'backup-id': '100' };
  assert.equal(b.pbsGroupId('main', '', g), 'main::vm/100');
  assert.deepEqual(b.pbsParseGroupId('main::vm/100'), { store: 'main', ns: '', type: 'vm', id: '100' });
  assert.deepEqual(b.pbsParseGroupId(b.pbsGroupId('main', 'site-a/pve', g)), {
    store: 'main',
    ns: 'site-a/pve',
    type: 'vm',
    id: '100',
  });
  assert.equal(b.pbsParseGroupId('main:vm/100'), null);
  assert.equal(b.pbsParseGroupId(''), null);
});

test('pbsDeriveStatus resolves its status chain', () => {
  const now = 1_800_000_000_000;
  const fresh = { 'last-backup': now / 1000 - 3600 };
  const old = { 'last-backup': now / 1000 - 26 * 3600 };
  const ok = { verification: { state: 'ok' } };
  assert.equal(b.pbsDeriveStatus(fresh, ok, [], now), 'healthy');
  assert.equal(b.pbsDeriveStatus(fresh, ok, null, now), 'healthy');
  assert.equal(b.pbsDeriveStatus(fresh, ok, [{ starttime: now / 1000 - 60 }], now), 'running');
  const failedAfter = [{ starttime: now / 1000 - 60, endtime: now / 1000 - 30, status: 'connection error' }];
  assert.equal(b.pbsDeriveStatus(fresh, ok, failedAfter, now), 'error');
  const failedBefore = [{ starttime: now / 1000 - 7200, endtime: now / 1000 - 7100, status: 'connection error' }];
  assert.equal(b.pbsDeriveStatus(fresh, ok, failedBefore, now), 'healthy');
  const warned = [{ starttime: now / 1000 - 60, endtime: now / 1000 - 30, status: 'WARNINGS: 1' }];
  assert.equal(b.pbsDeriveStatus(fresh, ok, warned, now), 'healthy');
  assert.equal(b.pbsDeriveStatus(fresh, { verification: { state: 'failed' } }, [], now), 'error');
  assert.equal(b.pbsDeriveStatus(old, ok, [], now), 'warning');
  assert.equal(b.pbsDeriveStatus({}, null, null, now), 'warning');
});

test('backrestDeriveStatus reads the newest backup and today’s overdue flag', () => {
  const plan = (status, extra = {}) => ({
    recentBackups: {
      status,
      timestampMs: status.map((_, i) => String(2000 - i * 100)),
      durationMs: status.map(() => '50'),
    },
    ...extra,
  });
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_SUCCESS'])), 'healthy');
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_INPROGRESS', 'STATUS_ERROR'])), 'running');
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_ERROR', 'STATUS_SUCCESS'])), 'error');
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_WARNING'])), 'warning');
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_USER_CANCELLED'])), 'warning');
  assert.equal(b.backrestDeriveStatus(plan([])), 'warning');
  assert.equal(b.backrestDeriveStatus({}), 'warning');
  const overdue = { historyLast30days: [{ overdue: false }, { overdue: true }] };
  assert.equal(b.backrestDeriveStatus(plan(['STATUS_SUCCESS'], overdue)), 'missed');
});

test('backrestLatest skips a running backup and adds its duration', () => {
  const p = {
    recentBackups: {
      status: ['STATUS_INPROGRESS', 'STATUS_SUCCESS'],
      timestampMs: ['1800000003000', '1800000001000'],
      durationMs: ['10', '500'],
    },
  };
  assert.deepEqual(b.backrestLatest(p), { status: 'STATUS_SUCCESS', finishedMs: 1800000001500 });
  assert.equal(b.backrestLatest({ recentBackups: { status: ['STATUS_INPROGRESS'] } }), null);
});

test('backrestLatest reads an impossible finish time as unknown', () => {
  const p = { recentBackups: { status: ['STATUS_SUCCESS'], timestampMs: ['1e20'], durationMs: ['0'] } };
  assert.deepEqual(b.backrestLatest(p), { status: 'STATUS_SUCCESS', finishedMs: 0 });
});

test('pbsLogNamespace reads the namespace from the backup log line', () => {
  const line = snapPath =>
    `2026-10-23T14:09:01+00:00: starting new backup on datastore 'main' from ::ffff:10.0.2.2: "${snapPath}"`;
  assert.equal(b.pbsLogNamespace([line('host/nas/2026-10-23T14:08:57Z')]), '');
  assert.equal(b.pbsLogNamespace([line('ns/site-b/host/nas/2026-10-23T14:08:59Z')]), 'site-b');
  assert.equal(b.pbsLogNamespace([line('ns/site-b/ns/inner/host/nas/2026-10-23T14:09:01Z')]), 'site-b/inner');
  assert.equal(b.pbsLogNamespace(['protocol upgrade done', line('vm/100/2026-10-23T14:08:57Z')]), '');
  assert.equal(b.pbsLogNamespace(['protocol upgrade done']), null);
  assert.equal(b.pbsLogNamespace([line('ns/site-b')]), null);
  assert.equal(b.pbsLogNamespace([null, 7]), null);
});

test('plausibleMs and epochMs accept only dates this century', () => {
  assert.equal(b.plausibleMs('1800000000000'), 1800000000000);
  assert.equal(b.plausibleMs(1e20), null);
  assert.equal(b.plausibleMs('soon'), null);
  assert.equal(b.plausibleMs(1500), null);
  assert.equal(b.epochMs(1800000000), 1800000000000);
  assert.equal(b.epochMs(null), null);
  assert.equal(b.epochMs(''), null);
  assert.equal(b.epochMs(1e17), null);
});

test('backrestPausedUntil returns the end of an active pause only', () => {
  const now = 1800000000000;
  const runtime = { pausedPlansUntilMs: { photos: String(now + 3600000) }, serverTimeMs: String(now) };
  assert.equal(b.backrestPausedUntil('photos', runtime, 0), now + 3600000);
  assert.equal(b.backrestPausedUntil('music', runtime, now), null);
  assert.equal(b.backrestPausedUntil('photos', { ...runtime, serverTimeMs: String(now + 7200000) }, now), null);
  assert.equal(b.backrestPausedUntil('photos', { pausedPlansUntilMs: runtime.pausedPlansUntilMs }, now), now + 3600000);
  assert.equal(b.backrestPausedUntil('photos', { pausedPlansUntilMs: { photos: '1e20' } }, now), null);
  assert.equal(b.backrestPausedUntil('constructor', runtime, now), null);
  assert.equal(b.backrestPausedUntil('photos', null, now), null);
  assert.equal(b.backrestPausedUntil('photos', {}, now), null);
});

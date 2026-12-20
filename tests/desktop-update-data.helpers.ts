import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
export const fileHash = (path: string) => sha256(readFileSync(path))
const catalog = (profile: string) => join(profile, 'folder-library-v1/catalog.sqlite')
const settings = 'Irodori.settings.sqlite'

function regular(path: string) {
  const stat = lstatSync(path)
  assert.ok(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid!())
  assert.equal(stat.mode & 0o022, 0)
  assert.equal(realpathSync(path), path)
  return stat
}

// Inspect only after exit. Immutable reads neither replay pending changes nor
// create WAL/SHM files, so reject even a dangling sidecar instead of ignoring it.
function closed<T>(path: string, inspect: (db: DatabaseSync) => T) {
  regular(path)
  for (const suffix of ['-wal', '-shm', '-journal'])
    assert.ok(!lstatSync(path + suffix, { throwIfNoEntry: false }), `Unexpected ${suffix} sidecar`)
  const url = pathToFileURL(path)
  url.search = '?mode=ro&immutable=1'
  const db = new DatabaseSync(url.href, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    return inspect(db)
  } finally {
    db.close()
  }
}

function single(db: DatabaseSync, query: string) {
  const rows = db.prepare(query).all()
  assert.equal(rows.length, 1)
  return { ...rows[0] }
}

export function migrationEvidence(profile: string, photos: string) {
  const folder = (path: string) =>
    closed(path, (db) => {
      const counts = single(
        db,
        `SELECT settings_version AS version,
          (SELECT count(*) FROM edits) AS histories,
          (SELECT coalesce(sum(json_array_length(data, '$.snapshots')),0) FROM edits) AS snapshots,
          (SELECT count(*) FROM edit_checkpoints) AS checkpoints FROM folder`,
      )
      assert.ok(Object.values(counts).every(Number.isSafeInteger))
      return counts
    })
  const backups = readdirSync(photos).filter((name) => name.endsWith('.bak'))
  return {
    catalog: closed(catalog(profile), (db) => single(db, 'PRAGMA user_version')),
    folder: folder(join(photos, settings)),
    backups: backups.map((name) => {
      assert.match(name, /^Irodori\.settings\.sqlite\.v21-[a-f0-9-]{36}\.bak$/)
      const path = join(photos, name)
      return { folder: folder(path), sha256: fileHash(path) }
    }),
  }
}

export function editorEvidence(profile: string, photos: string) {
  const workspace = closed(catalog(profile), (db) => {
    assert.equal(single(db, 'SELECT directory FROM folder_locations').directory, photos)
    assert.equal(db.prepare('SELECT 1 FROM displaced_folder_locations LIMIT 1').get(), undefined)
    const sources = db
      .prepare('SELECT photo_id, filename FROM folder_sources ORDER BY filename')
      .all()
    const state = single(db, 'SELECT data FROM workspace_state WHERE singleton=1')
    const { mode, activeId } = JSON.parse(String(state.data))
    const selected = db
      .prepare(
        `SELECT filename FROM workspace_selection
         LEFT JOIN folder_sources USING(photo_id) ORDER BY filename`,
      )
      .all()
    return {
      catalogVersion: single(db, 'PRAGMA user_version').user_version,
      filenames: sources.map((row) => row.filename),
      mode,
      active: sources.find((row) => row.photo_id === activeId)?.filename,
      selected: selected.map((row) => row.filename),
    }
  })
  const folder = closed(join(photos, settings), (db) => {
    const edits = db
      .prepare(
        `SELECT filename, data, json_array_length(data, '$.snapshots') AS snapshots,
          json_extract(data, '$.cursor') AS cursor
         FROM edits LEFT JOIN photos USING(id) ORDER BY filename`,
      )
      .all()
    assert.deepEqual(
      edits.map((row) => row.filename),
      workspace.filenames,
    )
    const checkpoints = db.prepare('SELECT data FROM edit_checkpoints ORDER BY id').all()
    return {
      settingsVersion: single(db, 'SELECT settings_version FROM folder').settings_version,
      historyHash: sha256(JSON.stringify(edits)),
      checkpointHash: sha256(JSON.stringify(checkpoints)),
      checkpoints: checkpoints.length,
      snapshots: edits.map((row) => row.snapshots),
      cursors: edits.map((row) => row.cursor),
    }
  })
  const preference = join(profile, 'preview-preference.json')
  assert.ok(regular(preference).size <= 65_536)
  const preview = JSON.parse(readFileSync(preference, 'utf8')).preference
  return { ...workspace, ...folder, preview }
}

import { createHash } from 'node:crypto'
import { constants, accessSync, lstatSync, realpathSync, type Stats } from 'node:fs'
import { basename, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { FolderLocation, FolderStatistics, Photo } from '../shared/contracts'
import { inspectPortableFolder, PORTABLE_SETTINGS_FILE } from './portable-folder'
import { rawDecoderId } from './processing/formats'

export interface RegisteredFolder {
  id: string
  directory: string
  portableId: string
  readOnly: boolean
}
export class FolderRegistrationConflict extends Error {
  constructor(
    readonly directory: string,
    readonly directoryIdentity: string,
    readonly previousId: string,
    readonly foundSettingsId: string | null,
  ) {
    super('This location no longer matches the previous folder. Choose Open Folder to reopen it.')
  }
}
/** Only explicit folder pickers supply a decision. Paths never come from the renderer. */
export type ResolveFolderConflict = (
  conflict: Pick<FolderRegistrationConflict, 'directory' | 'foundSettingsId'>,
) => Promise<'open-as-new' | { locate: string } | null>
export type IndexedFolder = Omit<RegisteredFolder, 'readOnly'> & {
  displaced: 0 | 1
  watchIdentity: string | null
}
export interface FolderEntry {
  photoId: string
  folderId: string
  portablePhotoId: string
  filename: string
  sourceHash: string
  witness: string
  derived: boolean
}
export type FolderSource = FolderEntry & {
  directory: string
  portableFolderId: string
  displaced: 0 | 1
}

export function fileWitness(info: Stats): string {
  return JSON.stringify([info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs])
}

export function folderAccess(directory: string): FolderLocation['availability'] {
  try {
    if (realpathSync(directory) !== directory || !lstatSync(directory).isDirectory())
      return 'offline'
    accessSync(directory, constants.R_OK | constants.X_OK)
  } catch {
    return 'offline'
  }
  try {
    accessSync(directory, constants.W_OK)
    const settings = join(directory, PORTABLE_SETTINGS_FILE)
    const info = lstatSync(settings, { throwIfNoEntry: false })
    if (info) {
      if (!info.isFile() || info.isSymbolicLink() || !(info.mode & 0o222)) return 'read-only'
      accessSync(settings, constants.W_OK)
    }
    if (!(lstatSync(directory).mode & 0o222)) return 'read-only'
    return 'online'
  } catch {
    return 'read-only'
  }
}

export const directoryIdentity = (stat: Stats) => JSON.stringify([stat.dev, stat.ino])

/** An empty mount point or a different drive at the same path isn't the registered folder.
 * Only display and availability polling reuse a successful check of an unchanged file. */
export function registeredFolderAccess(
  folder: IndexedFolder,
  verified?: Map<string, string>,
): FolderLocation['availability'] {
  if (folder.displaced) return 'offline'
  const access = folderAccess(folder.directory)
  if (access === 'offline') {
    verified?.delete(folder.id)
    return access
  }
  try {
    if (folder.portableId) {
      const key =
        verified &&
        JSON.stringify([
          folder.directory,
          folder.portableId,
          fileWitness(lstatSync(join(folder.directory, PORTABLE_SETTINGS_FILE))),
        ])
      if (key && verified.get(folder.id) === key) return access
      if (inspectPortableFolder(folder.directory, false, null)?.folderId !== folder.portableId)
        return 'offline'
      if (key) verified.set(folder.id, key)
    } else if (
      folder.watchIdentity &&
      directoryIdentity(lstatSync(folder.directory)) !== folder.watchIdentity
    ) {
      return 'offline'
    }
    return access
  } catch {
    verified?.delete(folder.id)
    return 'offline'
  }
}

export function referencedPath(
  source: Pick<FolderSource, 'directory' | 'filename' | 'derived'>,
): string {
  if (
    !source.filename ||
    source.filename === '.' ||
    source.filename === '..' ||
    basename(source.filename) !== source.filename
  )
    throw new Error('Invalid photo filename in folder registration.')
  const path = join(source.directory, source.filename)
  return source.derived ? join(path, 'linear.f32') : path
}

// Only folder_locations owns filesystem paths. Displaced registrations retain their last
// location for display and Locate, not as permission to use whatever is at that path now.
const allLocations = `(SELECT id,directory,portable_id,0 AS displaced FROM folder_locations
 UNION ALL SELECT id,directory,portable_id,1 AS displaced FROM displaced_folder_locations)`
const select = `SELECT photo_id AS photoId, folder_id AS folderId, portable_photo_id AS portablePhotoId,
 filename,source_hash AS sourceHash,witness,derived,directory,portable_id AS portableFolderId,displaced
 FROM folder_sources JOIN ${allLocations} AS locations ON folder_id = locations.id`
const locations = `SELECT id,directory,portable_id AS portableId,displaced,directory_identity AS watchIdentity
 FROM ${allLocations} LEFT JOIN folder_watches ON folder_id=id`

export class FolderSources {
  constructor(private db: DatabaseSync) {}
  private verifiedLocations = new Map<string, string>()

  location(folder: IndexedFolder): FolderLocation {
    return {
      id: folder.id,
      name: basename(folder.directory) || folder.directory,
      path: folder.directory,
      previous: Boolean(folder.displaced),
      availability: registeredFolderAccess(folder, this.verifiedLocations),
      watching: folder.watchIdentity !== null,
    }
  }
  initialize(): void {
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS folder_locations (id TEXT PRIMARY KEY, directory TEXT NOT NULL UNIQUE, portable_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS displaced_folder_locations (id TEXT PRIMARY KEY, directory TEXT NOT NULL, portable_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS folder_sources (photo_id TEXT PRIMARY KEY, folder_id TEXT NOT NULL, portable_photo_id TEXT NOT NULL,
      filename TEXT NOT NULL, source_hash TEXT NOT NULL, witness TEXT NOT NULL, derived INTEGER NOT NULL, UNIQUE(folder_id,filename));
    CREATE INDEX IF NOT EXISTS folder_content ON folder_sources(folder_id, source_hash);
    CREATE TABLE IF NOT EXISTS folder_watches (folder_id TEXT PRIMARY KEY, directory_identity TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS discovery_exclusions (folder_id TEXT NOT NULL, filename TEXT NOT NULL, PRIMARY KEY(folder_id,filename));
    CREATE TRIGGER IF NOT EXISTS exclude_removed_original AFTER DELETE ON folder_sources WHEN old.derived=0 BEGIN
      INSERT OR IGNORE INTO discovery_exclusions VALUES(old.folder_id,old.filename); END;
    CREATE TRIGGER IF NOT EXISTS forget_folder_source AFTER DELETE ON photos BEGIN DELETE FROM folder_sources WHERE photo_id=old.id; END;`)
  }
  folders(watchedOnly = false): IndexedFolder[] {
    return this.db
      .prepare(
        locations +
          (watchedOnly ? ' WHERE NOT displaced AND directory_identity IS NOT NULL' : '') +
          ' ORDER BY directory,displaced,id',
      )
      .all() as unknown as IndexedFolder[]
  }
  folder(id: string): IndexedFolder | undefined {
    return this.db.prepare(locations + ' WHERE id=?').get(id) as unknown as
      IndexedFolder | undefined
  }
  atDirectory(directory: string): IndexedFolder | undefined {
    return this.db.prepare(locations + ' WHERE NOT displaced AND directory=?').get(directory) as
      IndexedFolder | undefined
  }
  /** Settings reads the index on demand, never the originals or preview caches. */
  statistics(): FolderStatistics {
    const rows = this.db
      .prepare(
        `
      SELECT folder_id, CASE WHEN derived THEN 'Merge' ELSE json_extract(photo,'$.format') END AS format,
        COUNT(*) AS photos, SUM(CASE WHEN derived THEN 0 ELSE json_extract(photo,'$.bytes') END) AS bytes,
        COUNT(*) FILTER (WHERE json_extract(photo,'$.sourceStatus')='offline') AS offline
      FROM folder_sources JOIN photos ON photos.id=photo_id GROUP BY folder_id,format
    `,
      )
      .all() as {
      folder_id: string
      format: string
      photos: number
      bytes: number
      offline: number
    }[]
    const byFolder: FolderStatistics['byFolder'] = Object.create(null)
    const counts = new Map<string, number>()
    for (const row of rows) {
      const totals = (byFolder[row.folder_id] ??= { photos: 0, originalBytes: 0, offline: 0 })
      totals.photos += row.photos
      totals.originalBytes += row.bytes
      totals.offline += row.offline
      const format = rawDecoderId(row.format)
        ? 'RAW'
        : row.format === 'JPG'
          ? 'JPEG'
          : row.format === 'TIF'
            ? 'TIFF'
            : row.format
      counts.set(format, (counts.get(format) ?? 0) + row.photos)
    }
    return {
      byFolder,
      formats: Array.from(counts, ([format, count]) => ({ format, count })).sort(
        (a, b) => b.count - a.count || a.format.localeCompare(b.format),
      ),
    }
  }
  /** Bind confirmation to the registration and exact members, not the path or a count.
   * A discovery, relocation or same-count substitution invalidates the question. */
  removal(id: string, expected?: string) {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid folder ID.')
    const folder = this.folder(id)
    if (!folder) throw new Error('This folder is no longer in the Library.')
    const ids = this.db
      .prepare('SELECT photo_id FROM folder_sources WHERE folder_id=? ORDER BY photo_id')
      .all(id)
      .map((row) => String(row.photo_id))
    const token = createHash('sha256')
      .update(JSON.stringify([folder, ids]))
      .digest('hex')
    if (expected !== undefined && expected !== token)
      throw new Error('The folder changed. Review its photos and confirm removal again.')
    return { folder, ids, token }
  }
  forget(id: string): void {
    // The photo deletion trigger records exclusions, so clear them *after* removing members.
    this.db.prepare('DELETE FROM discovery_exclusions WHERE folder_id=?').run(id)
    this.db.prepare('DELETE FROM folder_watches WHERE folder_id=?').run(id)
    this.db.prepare('DELETE FROM folder_locations WHERE id=?').run(id)
    this.db.prepare('DELETE FROM displaced_folder_locations WHERE id=?').run(id)
  }
  setWatch(id: string, identity: string | null, excluded: string[]): void {
    if (identity === null) {
      this.db.prepare('DELETE FROM folder_watches WHERE folder_id=?').run(id)
      return
    }
    this.db.prepare('INSERT OR REPLACE INTO folder_watches VALUES(?,?)').run(id, identity)
    const exclude = this.db.prepare('INSERT OR IGNORE INTO discovery_exclusions VALUES(?,?)')
    for (const filename of excluded) exclude.run(id, filename)
  }
  ignoredForDiscovery(id: string): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT filename FROM folder_sources WHERE folder_id=?
        UNION ALL SELECT filename FROM discovery_exclusions WHERE folder_id=?`,
      )
      .all(id, id)
    return new Set(rows.map((row) => row.filename as string))
  }
  excludedFromDiscovery(id: string, filename: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM discovery_exclusions WHERE folder_id=? AND filename=?')
      .get(id, filename)
  }
  get(id: string): FolderSource | undefined {
    return this.db.prepare(select + ' WHERE photo_id=?').get(id) as unknown as
      FolderSource | undefined
  }
  byName(folder: string, name: string): FolderSource | undefined {
    return this.db
      .prepare(select + ' WHERE folder_id=? AND filename=?')
      .get(folder, name) as unknown as FolderSource | undefined
  }
  byHash(folder: string, hash: string): FolderSource[] {
    return this.db
      .prepare(select + ' WHERE folder_id=? AND source_hash=?')
      .all(folder, hash) as unknown as FolderSource[]
  }
  byPortableSource(folderId: string, photoId: string, hash: string): FolderSource[] {
    return this.db
      .prepare(select + ' WHERE portable_id=? AND portable_photo_id=? AND source_hash=?')
      .all(folderId, photoId, hash) as unknown as FolderSource[]
  }
  entries(folder: string): FolderSource[] {
    return this.db.prepare(select + ' WHERE folder_id=?').all(folder) as unknown as FolderSource[]
  }
  putFolder(folder: Omit<RegisteredFolder, 'readOnly'>): void {
    this.db
      .prepare(
        'INSERT INTO folder_locations(id,directory,portable_id) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET directory=excluded.directory,portable_id=excluded.portable_id',
      )
      .run(folder.id, folder.directory, folder.portableId)
  }
  /** Called within the catalog writer transaction that also registers the replacement. */
  displace(id: string, directory: string): void {
    const saved = this.db
      .prepare(
        'INSERT INTO displaced_folder_locations SELECT id,directory,portable_id FROM folder_locations WHERE id=? AND directory=?',
      )
      .run(id, directory)
    if (!saved.changes) throw new Error('The previous folder changed. Choose the folder again.')
    this.db.prepare('DELETE FROM folder_locations WHERE id=?').run(id)
    this.db
      .prepare(
        `UPDATE photos SET photo=json_set(photo,'$.sourceStatus','offline')
         WHERE id IN (SELECT photo_id FROM folder_sources WHERE folder_id=?)`,
      )
      .run(id)
    this.db.exec('UPDATE browse_state SET revision=revision+1')
  }
  putEntry(e: FolderEntry): void {
    this.db
      .prepare(
        `INSERT INTO folder_sources(photo_id,folder_id,portable_photo_id,filename,source_hash,witness,derived) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(photo_id) DO UPDATE SET folder_id=excluded.folder_id, portable_photo_id=excluded.portable_photo_id,filename=excluded.filename, source_hash=excluded.source_hash,witness=excluded.witness,derived=excluded.derived`,
      )
      .run(
        e.photoId,
        e.folderId,
        e.portablePhotoId,
        e.filename,
        e.sourceHash,
        e.witness,
        Number(e.derived),
      )
  }
  status(source: FolderSource): NonNullable<Photo['sourceStatus']> {
    if (source.displaced) return 'offline'
    try {
      const path = referencedPath(source)
      if (realpathSync(path) !== path) return 'changed'
      const info = lstatSync(path)
      if (!info.isFile() || fileWitness(info) !== source.witness) return 'changed'
      return folderAccess(source.directory)
    } catch {
      return 'offline'
    }
  }
}

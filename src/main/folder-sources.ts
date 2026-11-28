import { constants, accessSync, lstatSync, realpathSync, type Stats } from 'node:fs'
import { basename, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { FolderLocation, Photo } from '../shared/contracts'
import { PORTABLE_SETTINGS_FILE } from './portable-folder'

export interface RegisteredFolder {
  id: string
  directory: string
  portableId: string
  readOnly: boolean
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
export type FolderSource = FolderEntry & { directory: string; portableFolderId: string }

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

const select = `SELECT photo_id AS photoId, folder_id AS folderId, portable_photo_id AS portablePhotoId,
 filename,source_hash AS sourceHash,witness,derived,directory,portable_id AS portableFolderId
 FROM folder_sources JOIN folder_locations ON folder_id = folder_locations.id`

export class FolderSources {
  constructor(private db: DatabaseSync) {}
  initialize(): void {
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS folder_locations (id TEXT PRIMARY KEY, directory TEXT NOT NULL UNIQUE, portable_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS folder_sources (photo_id TEXT PRIMARY KEY, folder_id TEXT NOT NULL, portable_photo_id TEXT NOT NULL,
      filename TEXT NOT NULL, source_hash TEXT NOT NULL, witness TEXT NOT NULL, derived INTEGER NOT NULL, UNIQUE(folder_id,filename));
    CREATE INDEX IF NOT EXISTS folder_content ON folder_sources(folder_id, source_hash);
    CREATE TRIGGER IF NOT EXISTS forget_folder_source AFTER DELETE ON photos BEGIN DELETE FROM folder_sources WHERE photo_id=old.id; END;`)
  }
  folders(): Omit<RegisteredFolder, 'readOnly'>[] {
    return this.db
      .prepare(
        'SELECT id,directory,portable_id AS portableId FROM folder_locations ORDER BY directory',
      )
      .all() as unknown as Omit<RegisteredFolder, 'readOnly'>[]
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

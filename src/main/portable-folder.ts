import { randomBytes, randomUUID } from 'node:crypto'
import {
  accessSync,
  closeSync,
  constants,
  copyFileSync,
  fsyncSync,
  lstatSync,
  openSync,
  unlinkSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { migrateEditingSettings, supportsEditingSettings } from './catalog/editing-migration'
import { validateCheckpointSettings, validateEditCheckpoint } from '../shared/edit-checkpoints'
import { SETTINGS_VERSION, type EditHistory, type EditSettings } from '../shared/edits'
import { nativeUpscaling } from '../shared/upscaling'
import { MaskContentStore } from './mask-store'
import { installRetouchSchema, RetouchAssets } from './retouch/store'

export const PORTABLE_SETTINGS_FILE = 'Irodori.settings.sqlite'
export const PORTABLE_FORMAT_VERSION = 1
export const newPortablePhotoId = () => randomBytes(32).toString('hex')
const hexId = /^[0-9a-f]{64}$/
const applicationId = 0x49524f44

export interface PortablePhotoRecord {
  photoId: string
  filename: string
  sourceHash: string
  generation: number
  revisionToken: string
}
export interface PortableBinding extends Omit<PortablePhotoRecord, 'generation' | 'revisionToken'> {
  directory: string
  folderId: string
}
export interface PortableBindRequest {
  localPhotoId: string
  binding: PortableBinding
  source?: PortableBinding
  readOnly?: boolean
}
/** A missing or different identity is recoverable; an unreadable settings file is not. */
export class PortableFolderMismatch extends Error {
  constructor(readonly foundId: string | null) {
    super('The folder settings do not match the previous folder.')
  }
}
export function validatePortableIdentity(photoId: string, filename: string, sourceHash: string) {
  if (
    !hexId.test(photoId) ||
    !hexId.test(sourceHash) ||
    !filename ||
    basename(filename) !== filename ||
    ['.', '..'].includes(filename) ||
    filename.includes('\0')
  )
    throw new Error('Invalid portable photo identity.')
}
function permissions(path: string): boolean {
  try {
    if (!(lstatSync(path).mode & 0o222)) return false
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}
function syncDirectory(directory: string) {
  if (process.platform === 'win32') return
  const fd = openSync(directory, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function initialize(db: DatabaseSync) {
  db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN IMMEDIATE;
    PRAGMA application_id=${applicationId}; PRAGMA user_version=${PORTABLE_FORMAT_VERSION};
    CREATE TABLE folder (id TEXT PRIMARY KEY, settings_version INTEGER NOT NULL);
    CREATE TABLE photos (id TEXT PRIMARY KEY, filename TEXT UNIQUE NOT NULL, source_hash TEXT NOT NULL,
      generation INTEGER NOT NULL CHECK(generation >= 0), revision_token TEXT NOT NULL);
    CREATE TABLE edits (id TEXT PRIMARY KEY REFERENCES photos(id), data TEXT NOT NULL);
    CREATE TABLE edit_checkpoints (id TEXT PRIMARY KEY, photo_id TEXT NOT NULL REFERENCES photos(id),
      name_key TEXT NOT NULL, created_at TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(photo_id,name_key));`)
  const id = randomUUID()
  db.prepare('INSERT INTO folder VALUES (?,?)').run(id, SETTINGS_VERSION)
  new MaskContentStore(db).initialize()
  installRetouchSchema(db)
  db.exec('COMMIT')
  return id
}

export interface PortableMigration {
  from: number
  apply(db: DatabaseSync): void
  validate(db: DatabaseSync): void
}
/** Future migrations register one validated step per released format. The prior image is retained. */
export function migratePortableFolder(
  db: DatabaseSync,
  path: string,
  from: number,
  to: number,
  steps: readonly PortableMigration[],
) {
  return runPortableMigration(
    db,
    path,
    from,
    to,
    steps,
    () => Number(db.prepare('PRAGMA user_version').get()?.user_version),
    (version) => db.exec('PRAGMA user_version=' + version),
  )
}

function runPortableMigration(
  db: DatabaseSync,
  path: string,
  from: number,
  to: number,
  steps: readonly PortableMigration[],
  readVersion: () => number,
  setVersion: (version: number) => void,
) {
  const chain: PortableMigration[] = []
  for (let version = from; version < to; version++) {
    const step = steps.find((s) => s.from === version)
    if (!step) throw new Error('This folder settings version is unsupported.')
    chain.push(step)
  }
  if (!chain.length) return
  db.exec('BEGIN EXCLUSIVE')
  try {
    if (readVersion() !== from)
      throw new Error('Folder settings changed during migration. Reopen the folder.')
    const backup = path + '.v' + from + '-' + randomUUID() + '.bak'
    copyFileSync(path, backup, constants.COPYFILE_EXCL)
    const fd = openSync(backup, 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    syncDirectory(dirname(path))
    for (const step of chain) {
      step.apply(db)
      step.validate(db)
      setVersion(step.from + 1)
    }
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export interface PortableSettingsMigration {
  from: number
  validatePrevious(settings: unknown): void
  transform(settings: Record<string, unknown>): Record<string, unknown>
  validate(settings: unknown): void
}

/** Settings changes cover current/undo/redo and independent named versions in the same transaction. */
export function migratePortableSettings(
  db: DatabaseSync,
  path: string,
  from: number,
  to: number,
  steps: readonly PortableSettingsMigration[],
) {
  const masks = new MaskContentStore(db),
    repairs = new RetouchAssets(db, '')
  const mapped = steps.map((step): PortableMigration => ({
    from: step.from,
    apply() {
      const migrate = (photoId: string, settings: EditSettings) => {
        if (settings.version !== step.from) throw new Error('Inconsistent saved settings version.')
        step.validatePrevious(settings)
        const result = step.transform(settings as unknown as Record<string, unknown>)
        if (result.version !== step.from + 1) throw new Error('Invalid migrated settings version.')
        step.validate(result)
        const migrated = result as unknown as EditSettings
        masks.content(photoId, migrated.maskStack)
        for (const repair of migrated.retouch ?? []) repairs.read(photoId, repair)
        return migrated
      }
      const update = db.prepare('UPDATE edits SET data=? WHERE id=?')
      for (const record of db.prepare('SELECT id,data FROM edits').iterate()) {
        const id = String(record.id),
          history = JSON.parse(String(record.data)) as EditHistory
        if (
          history.photoId !== id ||
          !Number.isSafeInteger(history.cursor) ||
          history.cursor < 0 ||
          !Array.isArray(history.snapshots) ||
          history.cursor >= history.snapshots.length ||
          JSON.stringify(history.settings) !==
            JSON.stringify(history.snapshots[history.cursor].settings)
        )
          throw new Error('Invalid saved edit history.')
        for (const snapshot of history.snapshots) snapshot.settings = migrate(id, snapshot.settings)
        history.settings = history.snapshots[history.cursor].settings
        update.run(JSON.stringify(history), id)
      }
      const updateVersion = db.prepare('UPDATE edit_checkpoints SET data=? WHERE id=?')
      for (const record of db.prepare('SELECT photo_id,id,data FROM edit_checkpoints').iterate()) {
        const checkpoint = JSON.parse(String(record.data))
        validateEditCheckpoint(checkpoint, step.validatePrevious)
        if (checkpoint.photoId !== record.photo_id || checkpoint.id !== record.id)
          throw new Error('Invalid saved version identity.')
        checkpoint.settings = migrate(checkpoint.photoId, checkpoint.settings)
        updateVersion.run(JSON.stringify(checkpoint), checkpoint.id)
      }
    },
    validate() {
      if (
        db
          .prepare('SELECT 1 FROM photos LEFT JOIN edits USING(id) WHERE edits.id IS NULL LIMIT 1')
          .get()
      )
        throw new Error('Incomplete migrated edit history.')
    },
  }))
  runPortableMigration(
    db,
    path,
    from,
    to,
    mapped,
    () => Number(db.prepare('SELECT settings_version FROM folder').get()?.settings_version),
    (version) => {
      db.prepare('UPDATE folder SET settings_version=?').run(version)
      db.exec('UPDATE photos SET revision_token=lower(hex(randomblob(32))),generation=generation+1')
    },
  )
}

export function openPortableFolder(
  directory: string,
  write: boolean,
  expectedId?: string | null,
): { db: DatabaseSync; folderId: string } {
  if (!isAbsolute(directory)) throw new Error('Invalid portable folder path.')
  const path = join(directory, PORTABLE_SETTINGS_FILE)
  const details = lstatSync(path)
  if (!details.isFile() || details.isSymbolicLink())
    throw new Error('The folder settings must be an ordinary file.')
  if (write && (!permissions(directory) || !permissions(path)))
    throw new Error('The folder settings are read-only.')
  // Preview reads and the catalog writer use separate connections to this DELETE-journal
  // database. Let a brief commit lock clear, but never replay a write or wait indefinitely.
  const db = new DatabaseSync(path, { readOnly: !write, timeout: 50 })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;')
    if (db.prepare('PRAGMA application_id').get()?.application_id !== applicationId)
      throw new Error('Unrecognized folder settings file. Its contents were preserved.')
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    if (version > PORTABLE_FORMAT_VERSION)
      throw new Error('These folder settings require a newer version of Irodori.')
    if (db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete')
      throw new Error('Unsupported folder settings journal format.')
    if (version < PORTABLE_FORMAT_VERSION) {
      if (!write) throw new Error('These folder settings need a writable migration.')
      migratePortableFolder(db, path, version, PORTABLE_FORMAT_VERSION, [])
    }
    const rows = db.prepare('SELECT id, settings_version FROM folder LIMIT 2').all()
    if (
      rows.length !== 1 ||
      !Number.isSafeInteger(rows[0].settings_version) ||
      typeof rows[0].id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(rows[0].id)
    )
      throw new Error('Invalid or unsupported folder settings metadata.')
    const settingsVersion = Number(rows[0].settings_version)
    if (settingsVersion > SETTINGS_VERSION)
      throw new Error('These edits require a newer version of Irodori.')
    // Test identity before migrating any saved edits, including while a user is deciding
    // whether to open a different folder at this path.
    if (expectedId !== undefined && rows[0].id !== expectedId)
      throw new PortableFolderMismatch(rows[0].id)
    if (settingsVersion !== SETTINGS_VERSION) {
      if (!write) throw new Error('These folder settings need a writable migration.')
      const validateV21 = (value: unknown) => {
        if (!supportsEditingSettings(value as Record<string, unknown>, 33))
          throw new Error('Invalid version 21 folder edits.')
      }
      migratePortableSettings(db, path, settingsVersion, SETTINGS_VERSION, [
        {
          from: 20,
          validatePrevious(value) {
            if (!supportsEditingSettings(value as Record<string, unknown>, 32))
              throw new Error('Invalid version 20 folder edits.')
          },
          transform: (settings) => ({
            ...settings,
            version: 21,
            upscaling: { ...nativeUpscaling },
          }),
          validate: validateV21,
        },
        {
          from: 21,
          validatePrevious: validateV21,
          transform: migrateEditingSettings,
          validate: validateCheckpointSettings,
        },
      ])
    }
    return { db, folderId: rows[0].id }
  } catch (error) {
    db.close()
    throw error
  }
}

export function inspectPortableFolder(
  directory: string,
  create: boolean,
  filename?: string | null,
  allowMigration = create,
  expectedId?: string | null,
): { folderId: string; photos: PortablePhotoRecord[]; readOnly: boolean } | null {
  if (!isAbsolute(directory)) throw new Error('Invalid portable folder path.')
  const path = join(directory, PORTABLE_SETTINGS_FILE)
  try {
    if (!lstatSync(path, { throwIfNoEntry: false })) {
      if (expectedId) throw new PortableFolderMismatch(null)
      if (!create || !permissions(directory)) return null
      let fd: number
      try {
        fd = openSync(path, 'wx', 0o600)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EROFS' || code === 'EACCES') return null
        if (code === 'EEXIST')
          return inspectPortableFolder(directory, false, filename, allowMigration, expectedId)
        throw error
      }
      closeSync(fd)
      const db = new DatabaseSync(path)
      try {
        expectedId = initialize(db)
      } catch (error) {
        db.close()
        unlinkSync(path)
        throw error
      }
      db.close()
      syncDirectory(directory)
    }
    const readOnly = !permissions(directory) || !permissions(path)
    const { db, folderId } = openPortableFolder(directory, allowMigration && !readOnly, expectedId)
    try {
      const columns =
        'SELECT id AS photoId,filename,source_hash AS sourceHash,generation,revision_token AS revisionToken FROM photos'
      const photos = (filename === null
        ? []
        : filename === undefined
          ? db.prepare(columns).all()
          : db
              .prepare(columns + ' WHERE filename=?')
              .all(filename)) as unknown as PortablePhotoRecord[]
      for (const photo of photos) {
        validatePortableIdentity(photo.photoId, photo.filename, photo.sourceHash)
        if (
          !Number.isSafeInteger(photo.generation) ||
          photo.generation < 1 ||
          !/^[a-f0-9]{64}$/.test(photo.revisionToken)
        )
          throw new Error('Invalid folder settings revision.')
      }
      return { folderId, photos, readOnly }
    } finally {
      db.close()
    }
  } catch (error) {
    if (error instanceof PortableFolderMismatch) throw error
    throw new Error(
      'Cannot open folder settings: ' + (error instanceof Error ? error.message : String(error)),
      { cause: error },
    )
  }
}

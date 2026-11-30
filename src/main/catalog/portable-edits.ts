import { readDepthBase, saveDepthBase } from '../depth-blur/store'
import { createHash } from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import {
  validateCheckpointSettings,
  validateEditCheckpoint,
  editCheckpointNameKey,
} from '../../shared/edit-checkpoints'
import type { EditHistory, EditSettings } from '../../shared/edits'
import { MaskContentStore } from '../mask-store'
import { FolderSources } from '../folder-sources'
import { RetouchAssets } from '../retouch/store'
import {
  openPortableFolder,
  newPortablePhotoId,
  validatePortableIdentity,
  type PortableBinding,
  type PortableBindRequest,
} from '../portable-folder'

/** Local addresses and the last observed folder transaction. Never shipped with a collection. */
export function installPortableBindings(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS portable_bindings (
    local_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE, binding TEXT NOT NULL,
    generation INTEGER NOT NULL, read_only INTEGER NOT NULL, revision_token TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS remove_portable_binding AFTER DELETE ON photos
      BEGIN DELETE FROM portable_bindings WHERE local_id=old.id; END;`)
}

interface Endpoint {
  db: DatabaseSync
  id: string
}

/** The catalog uses globally unique UUIDs. Copied folders and imported edits get reversible
 * per-photo namespaces for checkpoint and asset keys; portable IDs survive every round trip. */
function namespace(from: string, to: string) {
  const mask = Buffer.from(from.slice(0, 32), 'hex')
  const other = Buffer.from(to.slice(0, 32), 'hex')
  for (let i = 0; i < 16; i++) mask[i] ^= other[i]
  mask[6] &= 0x0f
  mask[8] &= 0x3f
  return (id: string) => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
      throw new Error('Invalid saved asset or version ID.')
    const bytes = Buffer.from(id.replaceAll('-', ''), 'hex')
    for (let i = 0; i < 16; i++) bytes[i] ^= mask[i]
    const hex = bytes.toString('hex')
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-')
  }
}

function copyMaskTable(from: Endpoint, to: Endpoint, table: string, columns: string[]) {
  const fields = columns.join(',')
  const get = from.db.prepare(
    'SELECT ' + fields + ' FROM ' + table + ' WHERE photo_id=? AND hash=?',
  )
  const exists = to.db.prepare('SELECT 1 FROM ' + table + ' WHERE photo_id=? AND hash=?')
  const put = to.db.prepare(
    'INSERT INTO ' +
      table +
      ' (photo_id,hash,' +
      fields +
      ') VALUES (?,?,' +
      columns.map(() => '?').join(',') +
      ')',
  )
  for (const { hash } of from.db
    .prepare('SELECT hash FROM ' + table + ' WHERE photo_id=?')
    .iterate(from.id)) {
    if (exists.get(to.id, hash)) continue
    const row = get.get(from.id, hash)!
    put.run(to.id, hash, ...columns.map((column) => row[column]))
  }
}

function copyRetouch(from: Endpoint, to: Endpoint, translate: (s: string) => string) {
  const assetFields = ['patch', 'coverage', 'target', 'protect', 'patch_sha256', 'coverage_sha256']
  const read = from.db.prepare(
    'SELECT ' + assetFields.join(',') + ' FROM retouch_assets WHERE photo_id=? AND id=?',
  )
  const put = to.db.prepare('INSERT INTO retouch_assets VALUES (?,?,?,?,?,?,?,?)')
  const existing = to.db.prepare('SELECT 1 FROM retouch_assets WHERE photo_id=? AND id=?')
  const readTexture = from.db.prepare(
    'SELECT pixels,recipe,sha256 FROM retouch_textures WHERE asset_id=?',
  )
  const putTexture = to.db.prepare('INSERT INTO retouch_textures VALUES (?,?,?,?)')
  for (const { id } of from.db
    .prepare('SELECT id FROM retouch_assets WHERE photo_id=?')
    .iterate(from.id)) {
    const key = translate(String(id))
    if (existing.get(to.id, key)) continue
    const row = read.get(from.id, id)!
    for (const column of ['patch', 'coverage']) {
      const bytes = row[column]
      if (
        !(bytes instanceof Uint8Array) ||
        createHash('sha256').update(bytes).digest('hex') !== row[column + '_sha256']
      )
        throw new Error('Saved Retouch pixels failed integrity verification.')
    }
    put.run(key, to.id, ...assetFields.map((column) => row[column]))
    const texture = readTexture.get(id)
    if (texture) {
      if (
        !(texture.pixels instanceof Uint8Array) ||
        createHash('sha256').update(texture.pixels).digest('hex') !== texture.sha256
      )
        throw new Error('Saved texture pixels failed integrity verification.')
      putTexture.run(key, texture.recipe, texture.pixels, texture.sha256)
    }
  }
}

function copyState(from: Endpoint, to: Endpoint, validate: boolean) {
  const row = from.db.prepare('SELECT data FROM edits WHERE id=?').get(from.id)
  if (!row || typeof row.data !== 'string')
    throw new Error('The photograph has no confirmed edit history.')
  const history = JSON.parse(row.data) as EditHistory
  if (
    history.photoId !== from.id ||
    !Number.isSafeInteger(history.revision) ||
    history.revision < 0 ||
    !Array.isArray(history.snapshots) ||
    !Number.isSafeInteger(history.cursor) ||
    history.cursor < 0 ||
    history.cursor >= history.snapshots.length ||
    history.canUndo !== history.cursor > 0 ||
    history.canRedo !== history.cursor < history.snapshots.length - 1 ||
    JSON.stringify(history.settings) !== JSON.stringify(history.snapshots[history.cursor].settings)
  )
    throw new Error('Invalid saved edit history.')
  const translate = namespace(from.id, to.id)
  const masks = new MaskContentStore(from.db)
  const repairs = new RetouchAssets(from.db, '')
  const validatedStacks = new Set<string>()
  const copiedDepth = new Set<string>()
  const validatedRepairs = new Set<string>()
  const settings = (s: EditSettings) => {
    if (validate) {
      validateCheckpointSettings(s)
      const stack = JSON.stringify(s.maskStack)
      if (s.maskStack.length && !validatedStacks.has(stack)) {
        masks.content(from.id, s.maskStack)
        validatedStacks.add(stack)
      }
    }
    if (s.depthBlur && !copiedDepth.has(s.depthBlur.base.hash)) {
      saveDepthBase(to.db, to.id, s.depthBlur, readDepthBase(from.db, from.id, s.depthBlur.base))
      copiedDepth.add(s.depthBlur.base.hash)
    }
    for (const repair of s.retouch ?? []) {
      if (validate && !validatedRepairs.has(repair.assetId)) {
        repairs.read(from.id, repair)
        validatedRepairs.add(repair.assetId)
      }
      repair.assetId = translate(repair.assetId)
    }
  }
  history.photoId = to.id
  for (const snapshot of history.snapshots) {
    if (!Number.isFinite(Date.parse(snapshot.createdAt)))
      throw new Error('Invalid saved history timestamp.')
    settings(snapshot.settings)
  }
  history.settings = history.snapshots[history.cursor].settings
  copyMaskTable(from, to, 'mask_content', ['data', 'bytes'])
  copyMaskTable(from, to, 'mask_base_content', ['width', 'height', 'png', 'bytes'])
  copyRetouch(from, to, translate)
  to.db
    .prepare('INSERT INTO edits VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
    .run(to.id, JSON.stringify(history))
  to.db.prepare('DELETE FROM edit_checkpoints WHERE photo_id=?').run(to.id)
  const put = to.db.prepare(
    'INSERT INTO edit_checkpoints (id,photo_id,name_key,created_at,data) VALUES (?,?,?,?,?)',
  )
  for (const r of from.db
    .prepare('SELECT id,data FROM edit_checkpoints WHERE photo_id=?')
    .iterate(from.id)) {
    const v = JSON.parse(String(r.data))
    validateEditCheckpoint(v)
    if (v.photoId !== from.id || v.id !== r.id) throw new Error('Invalid stored version identity.')
    v.photoId = to.id
    v.id = translate(v.id)
    settings(v.settings)
    put.run(v.id, to.id, editCheckpointNameKey(v.name), v.createdAt, JSON.stringify(v))
  }
  return history.settings.processing
}

function opened(binding: PortableBinding, write: boolean) {
  validatePortableIdentity(binding.photoId, binding.filename, binding.sourceHash)
  const { db, folderId } = openPortableFolder(binding.directory, write)
  if (folderId !== binding.folderId) {
    db.close()
    throw new Error('The folder settings identity changed. Reopen the intended folder.')
  }
  return db
}
function stored(db: DatabaseSync, binding: PortableBinding) {
  const row = db
    .prepare('SELECT filename,source_hash,generation,revision_token FROM photos WHERE id=?')
    .get(binding.photoId)
  if (row && (row.filename !== binding.filename || row.source_hash !== binding.sourceHash))
    throw new Error('The source identity changed. The saved edits were preserved.')
  return row
}
function recordBinding(
  db: DatabaseSync,
  request: PortableBindRequest,
  generation: SQLInputValue,
  revisionToken: SQLInputValue = '',
) {
  db.prepare('INSERT OR REPLACE INTO portable_bindings VALUES (?,?,?,?,?)').run(
    request.localPhotoId,
    JSON.stringify(request.binding),
    generation,
    Number(!!request.readOnly),
    revisionToken,
  )
}
function install(db: DatabaseSync, source: Endpoint, localId: string) {
  const processing = copyState(source, { db, id: localId }, true)
  db.prepare('UPDATE photos SET processing_identity=? WHERE id=?').run(processing, localId)
  db.exec('UPDATE checkpoint_store SET revision=revision+1 WHERE singleton=1')
}

/** The local writer has already opened its catalog transaction. The folder is authoritative:
 * commit it before the disposable local index, which reopening can reconstruct after a crash. */
export function bindPortableEdits(db: DatabaseSync, request: PortableBindRequest) {
  const { binding, localPhotoId, source, readOnly } = request
  validatePortableIdentity(localPhotoId, binding.filename, binding.sourceHash)
  if (!db.prepare('SELECT 1 FROM photos WHERE id=?').get(localPhotoId))
    throw new Error('The photograph is unavailable.')
  if (readOnly && !binding.folderId) {
    recordBinding(db, request, 0)
    return
  }
  const side = opened(binding, !readOnly)
  try {
    side.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
    const row = stored(side, binding)
    if (
      !row &&
      db
        .prepare('SELECT 1 FROM portable_bindings WHERE local_id=? AND generation>0')
        .get(localPhotoId)
    )
      throw new Error('The saved photo record is missing. Its cached edits were preserved.')
    if (row) {
      install(db, { db: side, id: binding.photoId }, localPhotoId)
      recordBinding(db, request, row.generation, row.revision_token)
    } else if (readOnly) {
      recordBinding(db, request, 0)
    } else {
      if (source) {
        if (source.sourceHash !== binding.sourceHash) throw new Error('Import source hash changed.')
        const origin = opened(source, false)
        try {
          origin.exec('BEGIN')
          if (!stored(origin, source)) throw new Error('The imported edits are unavailable.')
          install(db, { db: origin, id: source.photoId }, localPhotoId)
        } finally {
          origin.close()
        }
      }
      const token = newPortablePhotoId()
      side
        .prepare('INSERT INTO photos VALUES (?,?,?,1,?)')
        .run(binding.photoId, binding.filename, binding.sourceHash, token)
      copyState({ db, id: localPhotoId }, { db: side, id: binding.photoId }, false)
      recordBinding(db, request, 1, token)
    }
    side.exec('COMMIT')
  } finally {
    side.close()
  }
}

export function portableEditTransaction<T>(db: DatabaseSync, id: string, work: () => T): T {
  const local = db
    .prepare(
      'SELECT binding,generation,read_only,revision_token FROM portable_bindings WHERE local_id=?',
    )
    .get(id)
  const record = db.prepare('SELECT photo FROM photos WHERE id=?').get(id)
  const folderId: unknown = record && JSON.parse(String(record.photo)).folderId
  if (folderId) {
    if (!local)
      throw new Error('Folder registration is incomplete. Reopen the folder before editing.')
    const folders = new FolderSources(db)
    const source = folders.get(id)
    if (!source || source.folderId !== folderId || folders.status(source) !== 'online')
      throw new Error(
        'The source is offline, changed or read-only. Reopen its folder before saving edits.',
      )
    const binding = JSON.parse(String(local.binding)) as PortableBinding
    if (
      source.directory !== binding.directory ||
      source.portableFolderId !== binding.folderId ||
      source.portablePhotoId !== binding.photoId ||
      source.sourceHash !== binding.sourceHash
    )
      throw new Error('Folder registration changed. Reopen the folder before editing.')
  }
  if (!local) return work()
  if (local.read_only)
    throw new Error('The folder settings are read-only. Your last saved edit was preserved.')
  const binding = JSON.parse(String(local.binding)) as PortableBinding
  let side: DatabaseSync | undefined
  try {
    side = opened(binding, true)
    side.exec('BEGIN IMMEDIATE')
    const row = stored(side, binding)
    if (!row || row.generation !== local.generation || row.revision_token !== local.revision_token)
      throw new Error(
        'Folder settings changed on disk. Reopen the folder to reload its saved edits.',
      )
    const result = work()
    copyState({ db, id }, { db: side, id: binding.photoId }, false)
    const token = newPortablePhotoId()
    side
      .prepare('UPDATE photos SET generation=generation+1,revision_token=? WHERE id=?')
      .run(token, binding.photoId)
    db.prepare(
      'UPDATE portable_bindings SET generation=generation+1,revision_token=? WHERE local_id=?',
    ).run(token, id)
    side.exec('COMMIT')
    return result
  } catch (error) {
    throw new Error(
      'Could not save folder settings. ' + (error instanceof Error ? error.message : String(error)),
      { cause: error },
    )
  } finally {
    side?.close()
  }
}

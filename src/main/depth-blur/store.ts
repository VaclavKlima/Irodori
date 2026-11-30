import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { validateDepthEdit, type DepthEdit, type DepthBase } from '../../shared/depth-blur'

function verified(bytes: unknown, base: DepthBase) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length !== 2 * base.width * base.height ||
    createHash('sha256').update(bytes).digest('hex') !== base.hash
  )
    throw new Error('Saved Depth Blur pixels are missing or damaged.')
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
export function readDepthBase(db: DatabaseSync, id: string, base: DepthBase) {
  const row = db
    .prepare('SELECT pixels FROM depth_bases WHERE photo_id=? AND hash=?')
    .get(id, base.hash)
  return verified(row?.pixels, base)
}
/** The caller owns the catalog or portable-folder transaction. Older folders acquire the table on first use. */
export function saveDepthBase(db: DatabaseSync, id: string, edit: DepthEdit, bytes?: Uint8Array) {
  validateDepthEdit(edit)
  if (bytes) {
    const pixels = verified(bytes, edit.base)
    db.exec(`CREATE TABLE IF NOT EXISTS depth_bases (photo_id TEXT NOT NULL, hash TEXT NOT NULL, pixels BLOB NOT NULL, PRIMARY KEY(photo_id,hash));
    CREATE TRIGGER IF NOT EXISTS remove_depth_bases AFTER DELETE ON photos BEGIN DELETE FROM depth_bases WHERE photo_id=old.id; END;`)
    db.prepare('INSERT OR IGNORE INTO depth_bases VALUES (?,?,?)').run(id, edit.base.hash, pixels)
  }
  readDepthBase(db, id, edit.base)
}

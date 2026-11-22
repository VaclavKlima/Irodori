import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { retouchLimits, type RetouchRepair } from '../../shared/retouch'
import type { RetouchRenderRepair } from '../../shared/retouch-render'

export interface RetouchAsset {
  id: string
  patch: Uint8Array
  coverage: Uint8Array
  target: Uint8Array
  protect: Uint8Array
}

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

export function installRetouchSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS retouch_assets (
      id TEXT PRIMARY KEY, photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
      patch BLOB NOT NULL, coverage BLOB NOT NULL, target BLOB NOT NULL, protect BLOB NOT NULL,
      patch_sha256 TEXT NOT NULL, coverage_sha256 TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS retouch_photo_assets ON retouch_assets(photo_id);
    CREATE TRIGGER IF NOT EXISTS remove_retouch AFTER DELETE ON photos
      BEGIN DELETE FROM retouch_assets WHERE photo_id = old.id; END;
  `)
}

export function publishRetouchAsset(
  db: DatabaseSync,
  photoId: string,
  repairs: RetouchRepair[],
  asset?: RetouchAsset,
): void {
  if (asset) {
    const repair = repairs.find((item) => item.assetId === asset.id)
    if (!repair) throw new Error('The repair pixels do not belong to this edit.')
    validateAsset(asset, repair.bounds.size)
    db.prepare('INSERT INTO retouch_assets VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      asset.id,
      photoId,
      asset.patch,
      asset.coverage,
      asset.target,
      asset.protect,
      sha256(asset.patch),
      sha256(asset.coverage),
    )
  }
  validateRetouchAssetReferences(db, photoId, repairs)
}

export function validateRetouchAssetReferences(
  db: DatabaseSync,
  photoId: string,
  repairs?: RetouchRepair[],
) {
  if (!repairs?.length) return
  const hasAsset = db.prepare('SELECT 1 FROM retouch_assets WHERE photo_id = ? AND id = ?')
  for (const repair of repairs)
    if (!hasAsset.get(photoId, repair.assetId))
      throw new Error('This edit refers to unavailable Retouch pixels.')
}

function validateAsset(asset: RetouchAsset, side: number): void {
  if (
    !(asset.patch instanceof Uint8Array) ||
    asset.patch.byteLength === 0 ||
    asset.patch.byteLength > retouchLimits.candidateBytes ||
    [asset.coverage, asset.target, asset.protect].some(
      (data) => !(data instanceof Uint8Array) || data.byteLength !== side * side,
    )
  )
    throw new Error('Invalid Retouch pixels or coverage.')
}

/** The catalog is durable. Render paths are disposable, main-owned leases for this launch. */
export class RetouchAssets {
  private materializations = new Map<string, Promise<Omit<RetouchRenderRepair, 'bounds'>>>()

  constructor(
    private db: DatabaseSync,
    private cache: string,
  ) {}

  read(photoId: string, repair: RetouchRepair): RetouchAsset {
    const asset = this.db
      .prepare(
        'SELECT id, patch, coverage, target, protect FROM retouch_assets WHERE photo_id = ? AND id = ?',
      )
      .get(photoId, repair.assetId) as RetouchAsset | undefined
    if (!asset) throw new Error('The saved Retouch pixels are unavailable.')
    validateAsset(asset, repair.bounds.size)
    return asset
  }

  async stage(
    directory: string,
    asset: RetouchAsset,
    placement: Pick<RetouchRepair, 'bounds' | 'hdr' | 'providerSide' | 'colorMatch'>,
  ) {
    validateAsset(asset, placement.bounds.size)
    return { ...(await this.materialize(directory, asset)), ...placement }
  }

  references(photoId: string, repairs: RetouchRepair[]): RetouchRenderRepair[] {
    const statement = this.db.prepare(
      'SELECT patch_sha256, coverage_sha256 FROM retouch_assets WHERE photo_id = ? AND id = ?',
    )
    return repairs
      .filter((repair) => repair.enabled)
      .map((repair) => {
        const row = statement.get(photoId, repair.assetId) as
          { patch_sha256: string; coverage_sha256: string } | undefined
        if (!row) throw new Error('The saved Retouch pixels are unavailable.')
        const directory = join(this.cache, photoId, repair.assetId)
        return {
          bounds: repair.bounds,
          ...(repair.hdr ? { hdr: repair.hdr } : {}),
          ...(repair.colorMatch ? { colorMatch: repair.colorMatch } : {}),
          ...(repair.providerSide === undefined ? {} : { providerSide: repair.providerSide }),
          patch: { path: join(directory, 'patch.png'), sha256: row.patch_sha256 },
          coverage: { path: join(directory, 'coverage.r8'), sha256: row.coverage_sha256 },
        }
      })
  }

  async render(photoId: string, repairs: RetouchRepair[]): Promise<RetouchRenderRepair[]> {
    const references = this.references(photoId, repairs)
    await Promise.all(
      repairs
        .filter((repair) => repair.enabled)
        .map((repair) => {
          const key = `${photoId}/${repair.assetId}`
          let files = this.materializations.get(key)
          if (!files) {
            files = this.materialize(
              join(this.cache, photoId, repair.assetId),
              this.read(photoId, repair),
            )
            this.materializations.set(key, files)
            void files.catch(() => this.materializations.delete(key))
          }
          return files
        }),
    )
    return references
  }

  async ensure(photoId: string, repairs?: RetouchRepair[]) {
    if (repairs?.some((repair) => repair.enabled)) await this.render(photoId, repairs)
  }

  async removePhoto(photoId: string) {
    const owned = [...this.materializations].filter(([key]) => key.startsWith(photoId + '/'))
    await Promise.allSettled(owned.map(([, work]) => work))
    for (const [key] of owned) this.materializations.delete(key)
    await rm(join(this.cache, photoId), { recursive: true, force: true })
  }

  private async materialize(directory: string, asset: RetouchAsset) {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const patch = join(directory, 'patch.png')
    const coverage = join(directory, 'coverage.r8')
    const outputs = [
      { path: patch, data: asset.patch },
      { path: coverage, data: asset.coverage },
    ]
    for (const { path, data } of outputs) {
      const temp = join(directory, randomUUID())
      try {
        await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
        await rename(temp, path)
      } finally {
        await rm(temp, { force: true })
      }
    }
    return {
      patch: { path: patch, sha256: sha256(asset.patch) },
      coverage: { path: coverage, sha256: sha256(asset.coverage) },
    }
  }
}

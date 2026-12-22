import { saveDepthBase } from '../depth-blur/store'
import { activeDepth } from '../../shared/depth-blur'
import { bindPortableEdits, portableEditTransaction } from './portable-edits'
import { FolderSources } from '../folder-sources'
import { publishRetouchAsset } from '../retouch/store'
import { MaskContentStore } from '../mask-store'
import { catalogTransaction } from './transaction'
import type { DatabaseSync } from 'node:sqlite'
import type { Photo } from '../../shared/contracts'
import { initialSettings, SETTINGS_VERSION, type EditHistory } from '../../shared/edits'
import { sameCropFraming } from '../../shared/crop'
import { spatialControlsKey } from '../../shared/detail-controls'
import { maskedTextureSettingsKey } from '../../shared/masked-texture'
import { supportsEditingSettings } from './editing-migration'
import {
  authoredGainMap,
  automaticLensSettings,
  PROCESSING_METADATA_VERSION,
  type ProcessingOptions,
} from '../../shared/lens'
import type { CatalogCommand } from './contracts'
import { StackMutations } from './stack-mutations'
import { BrowseMutations } from './browse-mutations'
import { WorkspaceMutations } from './workspace-mutations'
import { CameraMutations } from './camera-mutations'
import { ImportSourceMutations } from './import-source-mutations'
import { EditApplicationMutations } from '../edit-application-store'
import { ExportMutations } from './export-mutations'
import { PresetMutations } from '../preset-store'
import { EditCheckpointMutations } from '../edit-checkpoint-store'

/** Only the dedicated writer uses this after the explicit startup phase ends. */
export class CatalogMutations {
  readonly stacks: StackMutations
  readonly browse: BrowseMutations
  readonly workspace: WorkspaceMutations
  readonly camera: CameraMutations
  readonly sources: ImportSourceMutations
  readonly editApplications: EditApplicationMutations
  readonly exports: ExportMutations
  readonly presets: PresetMutations
  readonly checkpoints: EditCheckpointMutations
  constructor(readonly db: DatabaseSync) {
    this.stacks = new StackMutations(db)
    this.browse = new BrowseMutations(db)
    this.workspace = new WorkspaceMutations(db, this.browse)
    this.camera = new CameraMutations(db)
    this.sources = new ImportSourceMutations(db)
    this.exports = new ExportMutations(db)
    this.editApplications = new EditApplicationMutations(db)
    this.presets = new PresetMutations(db)
    this.checkpoints = new EditCheckpointMutations(db)
  }
  transaction<T>(work: () => T): T {
    return catalogTransaction(this.db, work)
  }
  private editTransaction<T>(id: string, work: () => T): T {
    return this.transaction(() => portableEditTransaction(this.db, id, work))
  }
  private photo(id: string): Photo {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid photo ID.')
    const row = this.db.prepare('SELECT photo FROM photos WHERE id = ?').get(id) as
      { photo: string } | undefined
    if (!row) throw new Error('This photo is unavailable.')
    return JSON.parse(row.photo)
  }
  readEdits(id: string): EditHistory {
    const row = this.db.prepare('SELECT data FROM edits WHERE id = ?').get(id) as
      { data: string } | undefined
    if (!row) throw new Error('This photo has no confirmed edit history.')
    const history = JSON.parse(row.data) as EditHistory
    if (
      history.settings.version !== SETTINGS_VERSION ||
      history.snapshots.some((snapshot) => snapshot.settings.version !== SETTINGS_VERSION)
    )
      throw new Error('These edits require a newer version of Irodori.')
    return history
  }
  /** Used only inside startup or the transaction that publishes processing metadata. */
  seedEdits(id: string, data: ProcessingOptions, createdAt: string): EditHistory {
    if (this.db.prepare('SELECT 1 FROM edits WHERE id = ?').get(id)) return this.readEdits(id)
    if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Invalid edit timestamp.')
    const settings = initialSettings(data.settings)
    const seed = this.db.prepare('SELECT processing_identity FROM photos WHERE id = ?').get(id) as
      { processing_identity: 'display-referred-v1' | 'hdr-v1' } | undefined
    if (!seed) throw new Error('This photo is unavailable.')
    if (!['display-referred-v1', 'hdr-v1'].includes(seed.processing_identity))
      throw new Error('This photo has an unsupported processing identity.')
    settings.processing = seed.processing_identity
    const history: EditHistory = {
      photoId: id,
      revision: data.revision,
      settings,
      canUndo: false,
      canRedo: false,
      cursor: 0,
      snapshots: [{ settings, createdAt }],
    }
    this.db.prepare('INSERT INTO edits (id, data) VALUES (?, ?)').run(id, JSON.stringify(history))
    return history
  }
  execute(command: CatalogCommand): unknown {
    switch (command.operation) {
      case 'portable.bind':
        return this.transaction(() => bindPortableEdits(this.db, command.payload))
      case 'checkpoint.create':
        return this.editTransaction(command.payload.photoId, () => {
          const { photoId, name, expectedRevision, id, createdAt } = command.payload
          this.photo(photoId)
          const history = this.readEdits(photoId)
          if (
            !Number.isSafeInteger(expectedRevision) ||
            expectedRevision < 0 ||
            history.revision !== expectedRevision
          )
            throw new Error('Edit conflict: reload the confirmed settings and try again.')
          return this.checkpoints.create({
            version: 1,
            kind: 'checkpoint',
            id,
            photoId,
            name,
            revision: 1,
            createdAt,
            updatedAt: createdAt,
            capturedFromRevision: history.revision,
            settings: history.settings,
          })
        })
      case 'checkpoint.rename':
        return this.editTransaction(command.payload.photoId, () =>
          this.checkpoints.rename(command.payload, command.payload.updatedAt),
        )
      case 'checkpoint.delete':
        return this.editTransaction(command.payload.photoId, () =>
          this.checkpoints.delete(command.payload),
        )
      case 'preset.create':
        return this.transaction(() => this.presets.create(command.payload.preset))
      case 'preset.update':
        return this.transaction(() =>
          this.presets.update(command.payload.preset, command.payload.expectedPresetRevision),
        )
      case 'preset.delete':
        return this.transaction(() =>
          this.presets.delete(command.payload.presetId, command.payload.expectedPresetRevision),
        )
      case 'processing.publish': {
        const { id, data, createdAt } = command.payload
        return this.transaction(() => {
          const photo = this.photo(id)
          this.db
            .prepare('INSERT OR REPLACE INTO processing (id, data) VALUES (?, ?)')
            .run(id, JSON.stringify(data))
          const history = this.seedEdits(id, data, createdAt)
          // A portable record already has an authored processing identity and complete history.
          if (
            authoredGainMap(data.metadata)?.state === 'supported' &&
            !this.db.prepare('SELECT 1 FROM portable_bindings WHERE local_id=?').get(id)
          ) {
            this.db.prepare("UPDATE photos SET processing_identity = 'hdr-v1' WHERE id = ?").run(id)
            history.settings.processing = 'hdr-v1'
            for (const snapshot of history.snapshots) snapshot.settings.processing = 'hdr-v1'
            this.db
              .prepare('UPDATE edits SET data = ? WHERE id = ?')
              .run(JSON.stringify(history), id)
          }
          this.browse.put(photo, data.metadata, undefined, this.stacks.capture(id) ?? undefined)
        })
      }
      case 'edits.commit': {
        const {
          history,
          expectedRevision,
          application,
          maskChunks,
          maskBases,
          checkpointRestore,
          retouchAsset,
        } = command.payload
        if (
          !Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 0 ||
          history.revision !== expectedRevision
        )
          throw new Error('Edit conflict: reload the confirmed settings and try again.')
        return this.editTransaction(history.photoId, () => {
          this.photo(history.photoId)
          const previous = this.readEdits(history.photoId)
          if (previous.revision !== expectedRevision)
            throw new Error('Edit conflict: reload the confirmed settings and try again.')
          if (checkpointRestore) {
            const checkpoint = this.checkpoints.expected(checkpointRestore)
            const source = this.db
              .prepare('SELECT processing_identity FROM photos WHERE id = ?')
              .get(history.photoId) as { processing_identity: string }
            if (source.processing_identity !== checkpoint.settings.processing)
              throw new Error(
                'The saved version source processing identity changed. Its settings were preserved.',
              )
            if (
              checkpoint.photoId !== history.photoId ||
              JSON.stringify(checkpoint.settings) !== JSON.stringify(history.settings)
            )
              throw new Error('The saved version changed before restoration.')
          }
          if (
            !Number.isSafeInteger(history.cursor) ||
            history.cursor < 0 ||
            history.cursor >= history.snapshots.length ||
            history.settings.version !== SETTINGS_VERSION ||
            history.snapshots.some((snapshot) => snapshot.settings.version !== SETTINGS_VERSION) ||
            JSON.stringify(history.settings) !==
              JSON.stringify(history.snapshots[history.cursor].settings)
          )
            throw new Error('Invalid confirmed edit history.')
          new MaskContentStore(this.db).publish(
            history.photoId,
            history.settings.maskStack,
            maskChunks,
            maskBases,
          )
          const lensChanged =
            previous.settings.processing !== history.settings.processing ||
            JSON.stringify(previous.settings.lens) !== JSON.stringify(history.settings.lens)
          for (const settings of [
            history.settings,
            ...history.snapshots.map((snapshot) => snapshot.settings),
          ])
            if (!supportsEditingSettings(settings as unknown as Record<string, unknown>))
              throw new Error('Invalid confirmed edit settings.')
          if (history.settings.depthBlur)
            saveDepthBase(
              this.db,
              history.photoId,
              history.settings.depthBlur,
              command.payload.depthBase,
            )
          if (retouchAsset || history.settings.retouch?.length)
            publishRetouchAsset(
              this.db,
              history.photoId,
              history.settings.retouch ?? [],
              retouchAsset,
            )
          const scaleChanged =
            previous.settings.upscaling.scale !== history.settings.upscaling.scale
          const geometryChanged =
            scaleChanged || !sameCropFraming(previous.settings.crop, history.settings.crop)
          const sourceChanged =
            scaleChanged ||
            JSON.stringify(
              activeDepth(previous.settings.depthBlur) && previous.settings.depthBlur,
            ) !==
              JSON.stringify(
                activeDepth(history.settings.depthBlur) && history.settings.depthBlur,
              ) ||
            spatialControlsKey(previous.settings) !== spatialControlsKey(history.settings) ||
            JSON.stringify(
              previous.settings.retouch
                ?.filter((repair) => repair.enabled)
                .map((repair) => repair.assetId) ?? [],
            ) !==
              JSON.stringify(
                history.settings.retouch
                  ?.filter((repair) => repair.enabled)
                  .map((repair) => repair.assetId) ?? [],
              )
          history.revision++
          history.canUndo = history.cursor > 0
          history.canRedo = history.cursor < history.snapshots.length - 1
          this.db
            .prepare('UPDATE edits SET data = ? WHERE id = ?')
            .run(JSON.stringify(history), history.photoId)
          if (application) this.editApplications.confirm(application, previous, history)
          // A local edit can leave entire overlay strips unchanged. Keep
          // global edits on the ordinary full-plane replacement path.
          const rasterOverlayOnly =
            sourceChanged &&
            !geometryChanged &&
            !lensChanged &&
            history.settings.processing === 'display-referred-v1' &&
            maskedTextureSettingsKey(previous.settings) !== undefined &&
            maskedTextureSettingsKey(history.settings) !== undefined &&
            JSON.stringify({ ...previous.settings, maskStack: [] }) ===
              JSON.stringify({ ...history.settings, maskStack: [] })
          return { history, lensChanged, geometryChanged, sourceChanged, rasterOverlayOnly }
        })
      }
      case 'edit-application.accept':
        return this.transaction(() =>
          this.editApplications.accept(command.payload.manifest, command.payload.task),
        )
      case 'edit-application.result':
        return this.transaction(() =>
          this.editApplications.result(command.payload.commit, command.payload.result),
        )
      case 'edit-application.task':
        return this.transaction(() => this.editApplications.task(command.payload.task))
      case 'edit-application.dismiss':
        return this.transaction(() => this.editApplications.dismiss(command.payload.id))
      case 'workspace.save':
        return this.workspace.save(command.payload)
      case 'stack.group': {
        const p = command.payload
        return this.stacks.group(p.ids, p.coverId, p.revision)
      }
      case 'stack.ungroup': {
        const p = command.payload
        return this.stacks.ungroup(p.id, p.revision)
      }
      case 'stack.remove': {
        const p = command.payload
        return this.stacks.remove(p.photoId, p.revision)
      }
      case 'stack.cover': {
        const p = command.payload
        return this.stacks.setCover(p.id, p.photoId, p.revision)
      }
      case 'stack.expanded': {
        const p = command.payload
        return this.stacks.setExpanded(p.id, p.expanded, p.revision)
      }
      case 'capture.publish':
        return this.transaction(() => {
          const p = command.payload,
            photo = this.photo(p.photoId)
          this.stacks.putCapture(p.photoId, p.metadata)
          const row = this.db.prepare('SELECT data FROM processing WHERE id = ?').get(p.photoId) as
            { data: string } | undefined
          this.browse.put(
            photo,
            row ? (JSON.parse(row.data) as ProcessingOptions).metadata : undefined,
            undefined,
            p.metadata,
          )
        })
      case 'capture.reconcile':
        return this.stacks.reconcileCaptures()
      case 'folder.status':
        return this.transaction(() => {
          this.db
            .prepare(
              `UPDATE photos SET photo=json_set(photo,'$.sourceStatus',?) WHERE id=?
               AND NOT EXISTS (SELECT 1 FROM folder_sources JOIN displaced_folder_locations
                 ON folder_id=displaced_folder_locations.id WHERE photo_id=photos.id)`,
            )
            .run(command.payload.status, command.payload.photoId)
          // A browse chunk contains the complete Photo, including source availability.
          this.db.prepare('UPDATE browse_state SET revision = revision + 1').run()
        })
      case 'folder.register':
        return this.transaction(() => {
          const sources = new FolderSources(this.db)
          const folder = command.payload
          if (folder.replaces) sources.displace(folder.replaces, folder.directory)
          sources.putFolder(folder)
        })
      case 'folder.remove':
        return this.transaction(() => {
          const sources = new FolderSources(this.db)
          const { id, token } = command.payload
          const { ids } = sources.removal(id, token)
          const remove = this.db.prepare('DELETE FROM photos WHERE id=?')
          for (const photoId of ids) {
            remove.run(photoId)
            this.stacks.repairRemoval(photoId)
          }
          sources.forget(id)
        })
      case 'folder.watch': {
        const { id, identity, excluded } = command.payload
        return this.transaction(() => new FolderSources(this.db).setWatch(id, identity, excluded))
      }
      case 'folder.locate':
        return this.transaction(() => {
          const { folder, previousDirectory, wasDisplaced, rows } = command.payload
          const sources = new FolderSources(this.db)
          const previous = sources.folder(folder.id)
          if (
            previous?.directory !== previousDirectory ||
            previous.displaced !== wasDisplaced ||
            sources.entries(folder.id).length !== rows.length
          )
            throw new Error('The folder changed during relocation. Try again.')
          if (wasDisplaced)
            this.db.prepare('DELETE FROM displaced_folder_locations WHERE id=?').run(folder.id)
          sources.putFolder(folder)
          for (const row of rows) {
            const source = sources.get(row.photoId)
            if (source?.folderId !== folder.id)
              throw new Error('The photo selection changed during relocation.')
            if (row.registration) {
              sources.putEntry(row.registration.folderSource)
              bindPortableEdits(this.db, row.registration.portable)
            }
            this.db
              .prepare("UPDATE photos SET photo=json_set(photo,'$.sourceStatus',?) WHERE id=?")
              .run(row.status, row.photoId)
          }
          this.db.prepare('UPDATE browse_state SET revision=revision+1').run()
        })
      case 'folder.bind':
        return this.transaction(() => {
          new FolderSources(this.db).putEntry(command.payload.folderSource)
          bindPortableEdits(this.db, command.payload.portable)
        })
      case 'folder.source':
        return this.transaction(() => {
          // A slow hash check must not recreate membership removed during the read.
          const { witness, photoId, folderId } = command.payload
          this.db
            .prepare('UPDATE folder_sources SET witness=? WHERE photo_id=? AND folder_id=?')
            .run(witness, photoId, folderId)
        })
      case 'original.publish':
        return this.transaction(() => {
          const { photo, processingIdentity, metadata, capture, createdAt } = command.payload
          this.db
            .prepare(
              'INSERT INTO photos (id, imported_at, photo, processing_identity) VALUES (?, ?, ?, ?)',
            )
            .run(photo.id, photo.importedAt, JSON.stringify(photo), processingIdentity)
          if (metadata) {
            const data: ProcessingOptions = {
              metadata,
              settings: automaticLensSettings,
              revision: 0,
            }
            this.db
              .prepare('INSERT OR REPLACE INTO processing (id, data) VALUES (?, ?)')
              .run(photo.id, JSON.stringify(data))
            this.seedEdits(photo.id, data, createdAt)
          }
          if (capture) this.stacks.putCapture(photo.id, capture)
          this.browse.put(photo, metadata, undefined, capture)
          if (command.payload.folderSource && command.payload.portable) {
            new FolderSources(this.db).putEntry(command.payload.folderSource)
            bindPortableEdits(this.db, command.payload.portable)
          }
        })
      case 'source.record': {
        const p = command.payload
        return this.transaction(() => this.sources.record(p.key, p.witness, p.photoId))
      }
      case 'camera.record': {
        const p = command.payload
        return this.transaction(() => this.camera.record(p.key, p.witness, p.photoId, p.proof))
      }
      case 'camera.sample': {
        const p = command.payload
        return this.transaction(() => this.camera.cacheSample(p.photoId, p.digest))
      }
      case 'removal.journal':
        return this.transaction(() => {
          const p = command.payload
          this.db.prepare('INSERT INTO removals (id, staged) VALUES (?, ?)').run(p.id, p.staged)
        })
      case 'removal.clear':
        return this.transaction(() => {
          this.db.prepare('DELETE FROM removals WHERE id = ?').run(command.payload.id)
        })
      case 'removal.finish':
        return this.transaction(() => {
          this.db.prepare('DELETE FROM photos WHERE id = ?').run(command.payload.id)
          this.stacks.repairRemoval(command.payload.id)
          this.db.prepare('DELETE FROM removals WHERE id = ?').run(command.payload.id)
        })
      case 'merge.journal':
        return this.transaction(() => {
          this.db
            .prepare(
              'INSERT INTO merge_publications (id, manifest_sha256, destination, filename) VALUES (?, ?, ?, ?)',
            )
            .run(
              command.payload.id,
              command.payload.manifestSha256,
              command.payload.destination,
              command.payload.filename,
            )
        })
      case 'merge.finish':
        return this.transaction(() => {
          this.db.prepare('DELETE FROM merge_publications WHERE id = ?').run(command.payload.id)
        })
      case 'merge.publish':
        return this.transaction(() => {
          const { manifest, createdAt } = command.payload,
            { photo, metadata } = manifest
          this.db
            .prepare(
              "INSERT OR IGNORE INTO photos (id, imported_at, photo, processing_identity) VALUES (?, ?, ?, 'hdr-v1')",
            )
            .run(photo.id, photo.importedAt, JSON.stringify(photo))
          this.db
            .prepare('INSERT OR IGNORE INTO derived_assets (id, manifest) VALUES (?, ?)')
            .run(photo.id, JSON.stringify(manifest))
          const options: ProcessingOptions = {
            processing: 'hdr-v1',
            metadata: {
              ...metadata,
              version: PROCESSING_METADATA_VERSION,
              mergeMaster: { asset: manifest.asset, recipe: manifest.recipe },
            },
            settings: { distortion: false, vignetting: false, chromaticAberration: false },
            revision: 0,
          }
          this.db
            .prepare('INSERT OR IGNORE INTO processing (id, data) VALUES (?, ?)')
            .run(photo.id, JSON.stringify(options))
          this.seedEdits(photo.id, options, createdAt)
          this.browse.put(photo, options.metadata, manifest)
          this.stacks.attachMerge(manifest)
          new FolderSources(this.db).putEntry(command.payload.folderSource)
          bindPortableEdits(this.db, command.payload.portable)
        })
      case 'export.authorize':
        return this.exports.authorize(command.payload)
      case 'export.accept': {
        const p = command.payload
        return this.exports.accept(p.manifest, p.task, p.custom)
      }
      case 'export.file': {
        const p = command.payload
        return this.transaction(() => this.exports.file(p.jobId, p.file))
      }
      case 'export.task':
        return this.transaction(() => this.exports.task(command.payload.task))
      case 'export.dismiss':
        return this.exports.dismiss(command.payload.id)
    }
  }
}

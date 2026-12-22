import type { BackgroundTask, Photo } from '../../shared/contracts'
import type { EditHistory } from '../../shared/edits'
import type { ProcessingOptions, ProcessingMetadata } from '../../shared/lens'
import type { ProcessingIdentity } from '../../shared/hdr'
import type { CaptureMetadata } from '../../shared/capture-sequence'
import type { WorkspaceChange } from '../../shared/workspace'
import type { StackSummary } from '../../shared/stacks'
import type { MergeManifest } from '../../shared/merge'
import type { ExportDestination } from '../../shared/export'
import type { CameraBinding, CameraSourceKey } from '../camera-recognition'
import type { ImportSourceWitness } from '../import-source-records'
import type { ExportFile, ExportManifest } from '../export/types'
import type { Grant } from '../export/store'

export interface FolderRegistration {
  folderSource: import('../folder-sources').FolderEntry
  portable: import('../portable-folder').PortableBindRequest
}

/** Main-only domain operations. No renderer, SQL text, callback or file execution API. */
export interface CatalogOperations {
  'portable.bind': { input: import('../portable-folder').PortableBindRequest; output: void }
  'checkpoint.create': {
    input: import('../../shared/edit-checkpoints').CreateEditCheckpointRequest & {
      id: string
      createdAt: string
    }
    output: import('../../shared/edit-checkpoints').EditCheckpoint
  }
  'checkpoint.rename': {
    input: import('../../shared/edit-checkpoints').RenameEditCheckpointRequest & {
      updatedAt: string
    }
    output: import('../../shared/edit-checkpoints').EditCheckpoint
  }
  'checkpoint.delete': {
    input: import('../../shared/edit-checkpoints').EditCheckpointRevisionRequest
    output: void
  }
  'preset.create': {
    input: { preset: import('../../shared/presets').EditingPreset }
    output: import('../../shared/presets').EditingPreset
  }
  'preset.update': {
    input: { preset: import('../../shared/presets').EditingPreset; expectedPresetRevision: number }
    output: import('../../shared/presets').EditingPreset
  }
  'preset.delete': { input: import('../../shared/presets').PresetRevisionRequest; output: void }
  'processing.publish': {
    input: { id: string; data: ProcessingOptions; createdAt: string }
    output: void
  }
  'edits.commit': {
    input: {
      history: EditHistory
      depthBase?: Uint8Array
      retouchAsset?: import('../retouch/store').RetouchAsset
      maskChunks?: import('../../shared/masks').MaskStrokeChunk[]
      maskBases?: import('../../shared/masks').MaskBaseContent[]
      expectedRevision: number
      application?: import('../edit-application-store').ApplicationCommit
      checkpointRestore?: import('../../shared/edit-checkpoints').EditCheckpointRevisionRequest
    }
    output: {
      history: EditHistory
      lensChanged: boolean
      geometryChanged: boolean
      sourceChanged: boolean
      rasterOverlayOnly: boolean
    }
  }
  'edit-application.accept': {
    input: {
      manifest: import('../edit-application-store').EditApplicationManifest
      task: BackgroundTask
    }
    output: void
  }
  'edit-application.result': {
    input: {
      commit: import('../edit-application-store').ApplicationCommit
      result: Pick<
        import('../../shared/edit-transfer').EditApplicationResult,
        'outcome' | 'message' | 'resultingRevision'
      >
    }
    output: void
  }
  'edit-application.task': { input: { task: BackgroundTask }; output: void }
  'edit-application.dismiss': { input: { id: string }; output: void }
  'workspace.save': { input: WorkspaceChange; output: number }
  'stack.group': {
    input: { ids: string[]; coverId: string; revision: number }
    output: StackSummary
  }
  'stack.ungroup': { input: { id: string; revision: number }; output: void }
  'stack.remove': { input: { photoId: string; revision: number }; output: StackSummary | null }
  'stack.cover': { input: { id: string; photoId: string; revision: number }; output: StackSummary }
  'stack.expanded': {
    input: { id: string; expanded: boolean; revision: number }
    output: StackSummary
  }
  'capture.publish': { input: { photoId: string; metadata: CaptureMetadata }; output: void }
  'capture.reconcile': { input: Record<string, never>; output: number }
  'folder.status': {
    input: { photoId: string; status: NonNullable<Photo['sourceStatus']> }
    output: void
  }
  'folder.register': {
    input: Omit<import('../folder-sources').RegisteredFolder, 'readOnly'> & { replaces?: string }
    output: void
  }
  'folder.remove': { input: { id: string; token: string }; output: void }
  'folder.watch': {
    input: { id: string; identity: string | null; excluded: string[] }
    output: void
  }
  'folder.locate': {
    input: {
      folder: import('../folder-sources').RegisteredFolder
      previousDirectory: string
      wasDisplaced: 0 | 1
      rows: {
        photoId: string
        status: NonNullable<Photo['sourceStatus']>
        registration?: FolderRegistration
      }[]
    }
    output: void
  }
  'folder.bind': { input: FolderRegistration; output: void }
  'folder.source': { input: import('../folder-sources').FolderEntry; output: void }
  'original.publish': {
    input: {
      photo: Photo
      folderSource?: import('../folder-sources').FolderEntry
      portable?: import('../portable-folder').PortableBindRequest
      processingIdentity: ProcessingIdentity
      metadata?: ProcessingMetadata
      capture?: CaptureMetadata
      createdAt: string
    }
    output: void
  }
  'source.record': {
    input: { key: string; witness: ImportSourceWitness; photoId: string }
    output: boolean
  }
  'camera.record': {
    input: {
      key: CameraSourceKey
      witness: ImportSourceWitness
      photoId: string
      proof: CameraBinding['proof']
    }
    output: void
  }
  'camera.sample': { input: { photoId: string; digest: string }; output: void }
  'removal.journal': { input: { id: string; staged: string }; output: void }
  'removal.clear': { input: { id: string }; output: void }
  'removal.finish': { input: { id: string }; output: void }
  'merge.journal': {
    input: { id: string; manifestSha256: string; destination: string; filename: string }
    output: void
  }
  'merge.finish': { input: { id: string }; output: void }
  'merge.publish': {
    input: { manifest: MergeManifest; createdAt: string } & FolderRegistration
    output: void
  }
  'export.authorize': { input: Omit<Grant, 'id'>; output: ExportDestination }
  'export.accept': {
    input: { manifest: ExportManifest; task: BackgroundTask; custom: boolean }
    output: void
  }
  'export.file': { input: { jobId: string; file: ExportFile }; output: void }
  'export.task': { input: { task: BackgroundTask }; output: void }
  'export.dismiss': { input: { id: string }; output: void }
}
export type CatalogOperation = keyof CatalogOperations
export type CatalogCommand<K extends CatalogOperation = CatalogOperation> = {
  [P in K]: { operation: P; payload: CatalogOperations[P]['input'] }
}[K]
export type CatalogOutput<K extends CatalogOperation> = CatalogOperations[K]['output']
export type CatalogRequest =
  { type: 'mutate'; sequence: number; command: CatalogCommand } | { type: 'close' }
export type CatalogResponse =
  | { type: 'ready' }
  | { type: 'result'; sequence: number; value: unknown }
  | { type: 'rejected'; sequence: number; message: string }
  | { type: 'closed' }

/** These commands are already admitted durable mutations; abort cannot undo a COMMIT. */
export interface CatalogCommands {
  command<K extends CatalogOperation>(command: CatalogCommand<K>): Promise<CatalogOutput<K>>
}

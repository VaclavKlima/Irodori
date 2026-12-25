import { isUpscaled } from '../../shared/upscaling'
import { authoredGainMap } from '../../shared/lens'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, lstat, mkdir, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { BackgroundTask, TaskErrorPage } from '../../shared/contracts'
import {
  defaultExportOptions,
  exportFilename,
  exportFormatLabel,
  exportPresets,
  validateCurrentExportOptions,
  validateExportPhotoIds,
  type ExportPreparation,
  type ExportStart,
} from '../../shared/export'
import { syncDirectory } from '../merge/store'
import { ForegroundYield, type WorkScheduler } from '../work-scheduler'
import { ExportStore } from './store'
import {
  cleanPartial,
  hashFile,
  identity,
  sameFile,
  sameSource,
  validateDirectory,
  ownedPartialName,
} from './files'
import type { ExportFile, ExportManifest, ExportSource, ExportRenderResult } from './types'
import { ExportProcess } from './process'
import { verifyExportEncoder } from './encoder'
import { verifyHeicCodec } from '../processing/heic-codec'
import { COLLECTION_CHUNK_SIZE } from '../../shared/collections'
import { exportPipeline, pipelineForFormat } from './pipeline'
import type { OutputProofPipeline } from '../../shared/export-proof'
import type { WorkingAssetLease, WorkingAssetRendition } from '../working-assets'
import type { ExportWorkerProgress, ExportWorkerProgressSnapshot } from '../../shared/export'
import { acceptExportWorkerProgress, exportProgressOwner } from './progress'
import { isUncropped } from '../../shared/crop'
import { resolveDetailSettings } from '../processing/detail-identity'
import { outputSharpeningMode } from '../../shared/output-sharpening'
import { hasMaskedTexture } from '../../shared/masked-texture'
import { retouchExportPolicy, retouchExportPolicies } from './retouch-policy'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const active = (task: BackgroundTask) => task.status === 'running' || task.status === 'cancelling'
const frozenWorkingAsset = (lease: WorkingAssetLease | undefined) =>
  lease
    ? structuredClone({
        identity: lease.identity,
        asset: lease.asset,
        backend: lease.backend,
        fallback: lease.fallback,
        detailSource: lease.detailSource,
        gridSource: lease.gridSource,
      })
    : undefined
export type ExportBoundary = 'partial' | 'ready' | 'publishing' | 'published' | 'recorded'
interface Job {
  manifest: ExportManifest
  task: BackgroundTask
  abort: AbortController
  work: Promise<void>
  started: boolean
  early?: Promise<void>
  workerProgress?: ExportWorkerProgressSnapshot
}
export class ExportJobs {
  private preparations = new Map<
    string,
    { sources: ExportSource[]; created: number; pipeline: OutputProofPipeline }
  >()
  private jobs = new Map<string, Job>()
  private leases = new Map<string, number>()
  private tail = Promise.resolve()
  private closed = false
  constructor(
    readonly store: ExportStore,
    private root: string,
    private scheduler: WorkScheduler,
    private readSource: (id: string) => Promise<ExportSource>,
    private current: (source: ExportSource) => boolean,
    private changed: () => void,
    private renderer: Pick<ExportProcess, 'render'> = new ExportProcess(),
    private boundary: (boundary: ExportBoundary) => Promise<void> = async () => {},
    private acquireWorkingAsset?: (
      source: ExportSource,
      signal: AbortSignal,
      rendition?: WorkingAssetRendition,
    ) => Promise<WorkingAssetLease | undefined>,
    private cropAdmission?: (
      signal: AbortSignal,
    ) => Promise<import('../../shared/crop-resources').CropAdmission>,
  ) {}
  private lease(id: string, delta: number) {
    const count = (this.leases.get(id) ?? 0) + delta
    if (count > 0) this.leases.set(id, count)
    else this.leases.delete(id)
  }
  leased(ids: string[]) {
    return ids.some((id) => this.leases.has(id))
  }
  hasActive() {
    return [...this.jobs.values()].some((j) => active(j.task))
  }
  has(id: string) {
    return this.jobs.has(id)
  }
  list() {
    return [...this.jobs.values()].map((j) => ({
      ...structuredClone(j.task),
      ...(j.workerProgress ? { exportWorkerProgress: structuredClone(j.workerProgress) } : {}),
    }))
  }
  async prepare(ids: string[]): Promise<ExportPreparation> {
    if (this.closed) throw new Error('Choose photographs to export.')
    const sources: ExportSource[] = []
    for (const id of validateExportPhotoIds(ids)) sources.push(await this.readSource(id))
    if (this.closed || sources.some((source) => !this.current(source)))
      throw new Error('Export targets changed. Open the export chooser again.')
    const id = randomUUID()
    for (const [key, entry] of this.preparations)
      if (Date.now() - entry.created > 15 * 60_000) this.preparations.delete(key)
    while (
      this.preparations.size &&
      (this.preparations.size >= 32 ||
        [...this.preparations.values()].reduce((n, p) => n + p.sources.length, sources.length) >
          100000)
    )
      this.preparations.delete(this.preparations.keys().next().value!)
    this.preparations.set(id, {
      sources: structuredClone(sources),
      created: Date.now(),
      pipeline: {
        ...exportPipeline(),
        ...retouchExportPolicies(sources),
      },
    })
    const targets = sources.map((s) => ({
      photoId: s.photo.id,
      filename: s.photo.filename,
      revision: s.processing.revision,
      hdr: s.hdr,
    }))
    const hdr = targets.filter((t) => t.hdr).length
    return { id, targets, hdr, sdr: targets.length - hdr }
  }
  dispose(id: string) {
    this.preparations.delete(id)
  }
  /** Short lived proof ownership protects the same originals as accepted exports. */
  acquireProofSource(preparationId: string, photoId: string) {
    const prepared = this.preparations.get(preparationId)
    const source = prepared?.sources.find((s) => s.photo.id === photoId)
    if (!source)
      throw new Error(
        'The photograph is outside this export preparation. Open the export chooser again.',
      )
    const validate = async () => {
      if (
        this.closed ||
        !prepared ||
        this.preparations.get(preparationId) !== prepared ||
        Date.now() - prepared.created > 15 * 60_000 ||
        prepared.sources.some((s) => !this.current(s))
      )
        throw new Error(
          'Export targets or edits changed, or preparation expired. Open the export chooser again.',
        )
      const info = await lstat(source.path)
      if (!info.isFile() || info.isSymbolicLink() || !sameSource(info, source.identity))
        throw new Error('An export source changed. Open the export chooser again.')
      if (prepared.sources.some((s) => !this.current(s)))
        throw new Error('Export targets or edits changed. Open the export chooser again.')
    }
    this.lease(photoId, 1)
    let released = false
    return {
      source: structuredClone(source),
      pipeline: structuredClone(prepared!.pipeline),
      validate,
      release: () => {
        if (!released) {
          released = true
          this.lease(photoId, -1)
        }
      },
    }
  }
  private preparationForStart(request: ExportStart) {
    if (
      this.closed ||
      !request ||
      typeof request !== 'object' ||
      Object.keys(request).some(
        (k) => !['preparationId', 'destinationId', 'action', 'options'].includes(k),
      )
    )
      throw new Error('Invalid export request.')
    const prepared = this.preparations.get(request.preparationId)
    if (!prepared || Date.now() - prepared.created > 15 * 60_000)
      throw new Error('Export preparation expired. Open the export chooser again.')
    return prepared
  }
  preparedPhotoIds(request: ExportStart): string[] {
    return this.preparationForStart(request).sources.map((source) => source.photo.id)
  }
  async start(request: ExportStart): Promise<string> {
    const prepared = this.preparationForStart(request)
    const preset = exportPresets.find((p) => p.id === request.action)
    if (!preset && !['custom', 'last-custom'].includes(request.action))
      throw new Error('Invalid export action.')
    if (request.action !== 'custom' && request.options !== undefined)
      throw new Error('Quick export settings cannot be overridden.')
    const options = validateCurrentExportOptions(
      preset
        ? { ...defaultExportOptions, quality: preset.quality }
        : request.action === 'custom'
          ? request.options
          : this.store.preferences().lastCustom,
    )
    const format = exportFormatLabel(options.format)
    if (options.output === 'hdr' && prepared.sources.some((s) => !s.hdr)) {
      const count = prepared.sources.filter((s) => !s.hdr).length
      throw new Error(
        `${count} ${count === 1 ? 'photo does' : 'photos do'} not support HDR ${format}. Choose Auto or SDR ${format}.`,
      )
    }
    const grant = this.store.grant(request.destinationId)
    if (options.format === 'heic') await verifyHeicCodec()
    else if (options.output !== 'sdr' && prepared.sources.some((source) => source.hdr))
      await verifyExportEncoder()
    await validateDirectory(grant)
    for (const source of prepared.sources) {
      const current = await lstat(source.path)
      if (!current.isFile() || current.isSymbolicLink() || !sameSource(current, source.identity))
        throw new Error('An export source changed. Open the export chooser again.')
    }
    return this.scheduler.run('interactive', () =>
      this.scheduler.mutate(async () => {
        if (
          this.closed ||
          !this.preparations.has(request.preparationId) ||
          prepared.sources.some((s) => !this.current(s))
        )
          throw new Error('Export targets or edits changed. Open the export chooser again.')
        const id = randomUUID()
        const pipeline = pipelineForFormat(prepared.pipeline, options.format)
        const manifest: ExportManifest = {
          version: 1,
          id,
          acceptedAt: new Date().toISOString(),
          rendering: prepared.pipeline.rendering,
          codec: pipeline.codec,
          pipeline: structuredClone(pipeline),
          destinationId: grant.id,
          options,
          sources: structuredClone(prepared.sources),
        }
        const task: BackgroundTask = {
          id,
          kind: 'export',
          title: `Exporting ${format}s`,
          status: 'running',
          errorCount: 0,
          progress: { completed: 0, total: manifest.sources.length, unit: 'items' },
          export: {
            exported: 0,
            skipped: 0,
            failed: 0,
            cancelled: 0,
            destinationId: grant.id,
            destinationLabel: grant.path,
          },
        }
        await this.store.accept(manifest, task, request.action === 'custom')
        this.preparations.delete(request.preparationId)
        const job: Job = {
          manifest,
          task,
          abort: new AbortController(),
          work: Promise.resolve(),
          started: false,
        }
        for (const s of manifest.sources) this.lease(s.photo.id, 1)
        this.jobs.set(id, job)
        job.work = this.scheduler.detached(() =>
          this.tail.then(() => {
            if (job.started) return job.early
            job.started = true
            return this.run(job)
          }),
        )
        this.tail = job.work.catch(() => undefined)
        this.changed()
        return id
      }),
    )
  }
  private async persist(job: Job) {
    await this.store.task(job.task)
    this.changed()
  }
  private async cleanup(job: Job, file: ExportFile) {
    if (!file.partial) return
    if (!ownedPartialName(job.manifest.id, file.index, file.partial))
      throw new Error('Unrecognized partial preserved for review.')
    const grant = this.store.grant(job.manifest.destinationId)
    await validateDirectory(grant)
    await cleanPartial(join(grant.path, file.partial), file.identity)
  }
  private async run(job: Job) {
    const { manifest, task, abort } = job
    let activeAttempt: object | undefined
    const held = new Set(manifest.sources.map((s) => s.photo.id))
    try {
      for (const [index, source] of manifest.sources.entries()) {
        const started = performance.now()
        let retries = 0,
          admittedMs = 0,
          sourceValidationMs = 0
        const file: ExportFile = {
          index,
          photoId: source.photo.id,
          filename: source.photo.filename,
          status: 'pending',
        }
        let workingAsset: WorkingAssetLease | undefined,
          primaryWorkingAsset: WorkingAssetLease | undefined
        try {
          abort.signal.throwIfAborted()
          task.detail = source.photo.filename
          task.phase = 'Rendering from frozen edits'
          await this.persist(job)
          const directory = join(this.root, 'export-work', manifest.id, String(index))
          const preparationDirectory = join(
            this.root,
            'export-work',
            manifest.id,
            `${index}-preparation`,
          )
          let rendered: ExportRenderResult | undefined
          do {
            const waitingStarted = performance.now()
            try {
              rendered = await this.scheduler.export(async (signal) => {
                admittedMs += performance.now() - waitingStarted
                const validationStarted = performance.now()
                await rm(directory, { recursive: true, force: true })
                await mkdir(directory, { recursive: true })
                if (!sameSource(await lstat(source.path), source.identity))
                  throw new Error('The export source changed.')
                if (
                  source.photo.assetKind !== 'derived' &&
                  (await hashFile(source.path)) !== (source.photo.sourceSha256 ?? source.photo.id)
                )
                  throw new Error('The original photograph is damaged.')
                if (
                  isUpscaled(source.processing.upscaling) ||
                  !source.processing.metadata.mergeMaster
                ) {
                  workingAsset ??= await this.acquireWorkingAsset?.(source, signal)
                  if (source.hdr && authoredGainMap(source.processing.metadata))
                    primaryWorkingAsset ??= await this.acquireWorkingAsset?.(
                      source,
                      signal,
                      'primary',
                    )
                }
                sourceValidationMs += performance.now() - validationStarted
                const detailActive = resolveDetailSettings(source.processing).active,
                  retouchActive = Boolean(source.processing.retouch?.length),
                  textureActive = hasMaskedTexture(source.processing.adjustments ?? {}),
                  cropActive = source.processing.crop && !isUncropped(source.processing.crop),
                  resizeActive =
                    manifest.options.size.mode !== 'original' ||
                    isUpscaled(source.processing.upscaling),
                  outputSharpeningActive = outputSharpeningMode(manifest.options) !== 'off',
                  heic = manifest.options.format === 'heic',
                  admission =
                    heic ||
                    cropActive ||
                    detailActive ||
                    source.processing.depthBlur ||
                    retouchActive ||
                    textureActive ||
                    resizeActive ||
                    outputSharpeningActive
                      ? await this.requireImageAdmission(
                          signal,
                          heic
                            ? 'HEIC'
                            : textureActive
                              ? 'Texture'
                              : detailActive
                                ? 'Detail'
                                : cropActive
                                  ? 'Crop'
                                  : retouchActive
                                    ? 'Retouch'
                                    : outputSharpeningActive
                                      ? 'Output sharpening'
                                      : source.processing.depthBlur
                                        ? 'Depth Blur'
                                        : 'Resize',
                        )
                      : undefined
                signal.throwIfAborted()
                const attempt = {}
                activeAttempt = attempt
                const workerProgressIdentity = {
                  exportId: manifest.id,
                  fileIndex: index,
                  attemptId: randomUUID(),
                }
                const diagnostic = (job.workerProgress ??= { counter: 0, dropped: 0, events: [] })
                diagnostic.active = {
                  fileIndex: index,
                  attemptId: workerProgressIdentity.attemptId,
                }
                const renderJob: Parameters<ExportProcess['render']>[0] = {
                  codecAdmission: heic ? admission : undefined,
                  retouchPolicy: retouchExportPolicy(source, manifest.pipeline),
                  texturePolicy: manifest.pipeline.texture
                    ? { ...manifest.pipeline.texture }
                    : undefined,
                  cropPolicy: manifest.pipeline.crop ? { ...manifest.pipeline.crop } : undefined,
                  cropAdmission: cropActive ? admission : undefined,
                  detailAdmission:
                    detailActive || textureActive || retouchActive || source.processing.depthBlur
                      ? admission
                      : undefined,
                  resizeAdmission: resizeActive ? admission : undefined,
                  outputSharpeningAdmission: outputSharpeningActive ? admission : undefined,
                  outputSharpeningPolicy: manifest.pipeline.outputSharpening
                    ? { ...manifest.pipeline.outputSharpening }
                    : undefined,
                  resizePolicy: manifest.pipeline.resize
                    ? { ...manifest.pipeline.resize }
                    : undefined,
                  detailPolicy: manifest.pipeline.detail
                    ? { ...manifest.pipeline.detail }
                    : undefined,
                  source: structuredClone(source),
                  options: structuredClone(manifest.options),
                  directory,
                  preparationDirectory,
                  workingAsset: frozenWorkingAsset(workingAsset),
                  primaryWorkingAsset: frozenWorkingAsset(primaryWorkingAsset),
                  hdr:
                    manifest.options.output === 'hdr' ||
                    (manifest.options.output === 'auto' && source.hdr),
                  workerProgressIdentity,
                }
                // A second native Texture pass needs at least the rolling
                // RGBA prefix and union alongside the displayed image.
                // When even those cannot fit, use the matching fenced files
                // with this attempt's admission, never an old reservation.
                const stack = workingAsset?.preparedMaskStack
                if (
                  stack &&
                  admission &&
                  textureActive &&
                  !renderJob.hdr &&
                  !detailActive &&
                  !cropActive &&
                  !isUpscaled(source.processing.upscaling) &&
                  admission.reservation.vramBytes +
                    stack.candidate.byteLength +
                    stack.union.byteLength >
                    admission.policy.vram.effectiveBytes
                )
                  renderJob.preparedMaskStack = { stack, admission }
                const owner = exportProgressOwner(
                  renderJob,
                  performance.timeOrigin + performance.now(),
                )!
                let previous: ExportWorkerProgress | undefined
                try {
                  return await this.renderer.render(renderJob, signal, (value) => {
                    if (
                      this.closed ||
                      signal.aborted ||
                      abort.signal.aborted ||
                      task.status !== 'running' ||
                      this.jobs.get(manifest.id) !== job ||
                      activeAttempt !== attempt
                    )
                      return
                    const accepted = acceptExportWorkerProgress(
                      value,
                      owner,
                      previous,
                      performance.timeOrigin + performance.now(),
                    )
                    if (!accepted) return
                    previous = accepted
                    diagnostic.counter++
                    if (diagnostic.events.length === 64) {
                      diagnostic.events.shift()
                      diagnostic.dropped++
                    }
                    diagnostic.events.push(accepted)
                    this.changed()
                  })
                } finally {
                  if (activeAttempt === attempt) {
                    activeAttempt = undefined
                    delete diagnostic.active
                    this.changed()
                  }
                }
              }, abort.signal)
            } catch (error) {
              if (!(error instanceof ForegroundYield)) throw error
              retries++
              task.phase = 'Waiting for foreground work'
              await this.persist(job)
            }
          } while (!rendered)
          abort.signal.throwIfAborted()
          file.diagnostics = rendered.diagnostics
          const publishStarted = performance.now()
          await this.publish(job, file, rendered)
          if (file.diagnostics) {
            file.diagnostics.retries = retries
            file.diagnostics.stages.admissionMs = admittedMs
            file.diagnostics.stages.sourceValidationMs = sourceValidationMs
            file.diagnostics.stages.publicationMs = performance.now() - publishStarted
            file.diagnostics.stages.fileMs = performance.now() - started
            await this.store.file(manifest.id, file)
            if (process.env.IRODORI_EXPORT_DIAGNOSTICS)
              console.info('Export diagnostics', { photoId: source.photo.id, ...file.diagnostics })
          }
        } catch (error) {
          let published = file.status === 'exported'
          if (file.status === 'publishing' && file.outputName && file.identity && file.sha256) {
            try {
              const grant = this.store.grant(manifest.destinationId)
              await validateDirectory(grant)
              const path = join(grant.path, file.outputName)
              published =
                sameFile(await lstat(path), file.outputIdentity ?? file.identity) &&
                (await hashFile(path)) === file.sha256
            } catch {
              /* Keep unverifiable outputs for explicit recovery review. */
            }
          }
          file.status = published ? 'exported' : abort.signal.aborted ? 'cancelled' : 'failed'
          file.message = published
            ? `Published before interruption: ${message(error)}`
            : abort.signal.aborted
              ? 'Export cancelled before publication.'
              : message(error)
          try {
            await this.cleanup(job, file)
          } catch (error) {
            file.message += ` Partial cleanup: ${message(error)}`
          }
          await this.store.file(manifest.id, file)
        } finally {
          // render() settles only after the worker and its process tree have exited.
          workingAsset?.release()
          primaryWorkingAsset?.release()
          this.lease(source.photo.id, -1)
          held.delete(source.photo.id)
          await rm(join(this.root, 'export-work', manifest.id, String(index)), {
            recursive: true,
            force: true,
          }).catch(() => {})
          await rm(join(this.root, 'export-work', manifest.id, `${index}-preparation`), {
            recursive: true,
            force: true,
          }).catch(() => {})
        }
        task.export![file.status as 'exported' | 'skipped' | 'failed' | 'cancelled']++
        task.progress!.completed++
        task.errorCount = task.export!.failed
        await this.persist(job)
      }
      task.status = abort.signal.aborted
        ? 'cancelled'
        : task.export!.failed
          ? 'failed'
          : 'completed'
    } catch (error) {
      task.status = 'failed'
      task.detail = message(error)
    } finally {
      for (const id of held) this.lease(id, -1)
      task.title =
        task.status === 'cancelled'
          ? 'Export cancelled'
          : task.status === 'failed'
            ? 'Export finished with errors'
            : 'Export complete'
      task.phase = undefined
      task.finishedAt = Date.now()
      await this.persist(job)
    }
  }
  private async requireImageAdmission(
    signal: AbortSignal,
    stage:
      | 'Crop'
      | 'Detail'
      | 'Depth Blur'
      | 'Resize'
      | 'Output sharpening'
      | 'Texture'
      | 'Retouch'
      | 'HEIC',
  ) {
    if (!this.cropAdmission) throw new Error(`${stage} export resource admission is unavailable.`)
    return structuredClone(await this.cropAdmission(signal))
  }
  private async publish(job: Job, file: ExportFile, rendered: { path: string; sha256: string }) {
    const grant = this.store.grant(job.manifest.destinationId)
    await validateDirectory(grant)
    file.partial = `.irodori-export-${job.manifest.id}-${file.index}-${randomUUID()}.partial`
    const partial = join(grant.path, file.partial)
    const handle = await open(partial, 'wx', 0o600)
    try {
      file.identity = identity(await handle.stat())
      file.status = 'writing'
      await this.store.file(job.manifest.id, file)
      await this.boundary('partial')
      for await (const chunk of createReadStream(rendered.path)) {
        job.abort.signal.throwIfAborted()
        await handle.writeFile(chunk)
      }
      await handle.sync()
      file.identity = identity(await handle.stat())
      file.sha256 = await hashFile(partial)
      if (file.sha256 !== rendered.sha256)
        throw new Error('Export validation failed before publication.')
      await this.store.file(job.manifest.id, file)
      await this.boundary('ready')
    } finally {
      await handle.close()
    }
    job.abort.signal.throwIfAborted()
    await this.scheduler.mutate(async () => {
      await validateDirectory(grant)
      const { names, format } = job.manifest.options
      const name = exportFilename(file.filename, names, file.index, format)
      for (let collision = 0; collision < 100000; collision++) {
        file.outputName = collision ? name.replace(/\.[^.]+$/, ` (${collision + 1})$&`) : name
        file.status = 'publishing'
        await this.store.file(job.manifest.id, file)
        await this.boundary('publishing')
        const owned = await lstat(partial)
        if (
          !owned.isFile() ||
          owned.isSymbolicLink() ||
          !sameFile(owned, file.identity!) ||
          (await hashFile(partial)) !== file.sha256
        )
          throw new Error('The owned export partial changed before publication.')
        try {
          const output = join(grant.path, file.outputName)
          try {
            await link(partial, output)
          } catch (linkError) {
            const code = (linkError as NodeJS.ErrnoException).code ?? ''
            if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(code))
              throw linkError
            const reserved = await open(output, 'wx', 0o600)
            try {
              file.outputIdentity = identity(await reserved.stat())
              await this.store.file(job.manifest.id, file)
              for await (const bytes of createReadStream(partial)) await reserved.writeFile(bytes)
              await reserved.sync()
            } catch (error) {
              await cleanPartial(output, file.outputIdentity)
              throw error
            } finally {
              await reserved.close()
            }
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
            throw new Error(
              `Cannot publish ${exportFormatLabel(format)} safely: ${message(error)}`,
              { cause: error },
            )
          if (job.manifest.options.existing === 'skip') {
            file.status = 'skipped'
            file.message = 'A file with this name already exists.'
            break
          }
          continue
        }
        await this.boundary('published')
        const publishedPath = join(grant.path, file.outputName)
        if (
          !sameFile(await lstat(publishedPath), file.outputIdentity ?? file.identity!) ||
          (await hashFile(publishedPath)) !== file.sha256
        )
          throw new Error(`The published ${exportFormatLabel(format)} could not be verified.`)
        await syncDirectory(grant.path)
        file.status = 'exported'
        await this.store.file(job.manifest.id, file)
        await this.boundary('recorded')
        break
      }
      if (file.status === 'publishing') throw new Error('Too many filename collisions.')
      await this.store.file(job.manifest.id, file)
      await this.cleanup(job, file)
    }, job.abort.signal)
  }
  async recover() {
    for (const { manifest, task } of this.store.jobs()) {
      const job: Job = {
        manifest,
        task,
        abort: new AbortController(),
        work: Promise.resolve(),
        started: false,
      }
      this.jobs.set(task.id, job)
      if (!active(task)) continue
      let folder: string | undefined
      try {
        folder = await validateDirectory(this.store.grant(manifest.destinationId))
      } catch {
        /* Preserve results when the destination is unavailable. */
      }
      const counts = { exported: 0, skipped: 0, failed: 0, cancelled: 0 }
      for (const file of this.store.files(task.id)) {
        if (
          file.status === 'publishing' &&
          folder &&
          file.outputName &&
          file.identity &&
          file.sha256
        ) {
          try {
            const path = join(folder, file.outputName)
            const info = await lstat(path)
            if (
              info.isFile() &&
              !info.isSymbolicLink() &&
              sameFile(info, file.outputIdentity ?? file.identity) &&
              (await hashFile(path)) === file.sha256
            )
              file.status = 'exported'
          } catch {
            /* Never alter a destination file during recovery. */
          }
        }
        if (['pending', 'writing', 'publishing'].includes(file.status)) {
          file.status = 'failed'
          file.message = 'Interrupted by application exit; encoding was not resumed.'
        }
        if (folder && file.partial && ownedPartialName(manifest.id, file.index, file.partial)) {
          try {
            await cleanPartial(join(folder, file.partial), file.identity)
          } catch (error) {
            file.message = `Partial cleanup failed: ${message(error)}`
          }
        }
        counts[file.status as keyof typeof counts]++
        await this.store.file(task.id, file)
      }
      task.export = { ...task.export!, ...counts }
      task.errorCount = counts.failed
      task.progress = {
        completed: manifest.sources.length,
        total: manifest.sources.length,
        unit: 'items',
      }
      task.status = 'failed'
      task.title = 'Export interrupted'
      task.phase = undefined
      task.finishedAt = Date.now()
      await this.store.task(task)
    }
    await rm(join(this.root, 'export-work'), { recursive: true, force: true })
  }
  results(id: string, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !this.jobs.has(id))
      throw new Error('Invalid export results request.')
    const { files, total } = this.store.filePage(id, offset, COLLECTION_CHUNK_SIZE)
    const { manifest } = this.jobs.get(id)!
    return {
      outputSharpening: outputSharpeningMode(manifest.options),
      outputSharpeningVersion: manifest.pipeline.outputSharpening?.filter ?? null,
      results: files.map(({ index, photoId, filename, outputName, status, message }) => ({
        index,
        photoId,
        filename,
        outputName,
        status,
        message,
      })),
      total,
    }
  }
  errors(id: string, offset = 0): TaskErrorPage {
    const { files, total } = this.store.filePage(id, offset, COLLECTION_CHUNK_SIZE, true)
    return {
      errors: files.map((f) => ({ filename: f.filename, message: f.message ?? 'Export failed.' })),
      total,
    }
  }
  async cancel(id: string) {
    const job = this.jobs.get(id)
    if (!job || !active(job.task)) return
    job.task.status = 'cancelling'
    job.task.title = 'Cancelling export…'
    job.abort.abort()
    // Capture the cancelling state before an early run can advance it. Persistence
    // and cleanup are both owned, so either rejection must still join the other.
    const persistence = this.persist(job)
    if (!job.started) {
      job.started = true
      job.early = this.scheduler.detached(() => this.run(job))
    }
    const settled = await Promise.allSettled([persistence, job.early ?? job.work])
    const failures = settled.flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    )
    if (failures.length === 1) throw failures[0]
    if (failures.length)
      throw new AggregateError(failures, 'Export cancellation could not save its final state.')
  }
  async dismiss(id: string) {
    const job = this.jobs.get(id)
    if (job && active(job.task)) throw new Error('Cancel the export before dismissing it.')
    await this.store.dismiss(id)
    this.jobs.delete(id)
    this.changed()
  }
  async destination(id: string) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('This export has been dismissed.')
    return validateDirectory(this.store.grant(job.manifest.destinationId))
  }
  async close() {
    this.closed = true
    this.preparations.clear()
    for (const job of this.jobs.values()) if (active(job.task)) job.abort.abort()
    await this.tail
  }
}

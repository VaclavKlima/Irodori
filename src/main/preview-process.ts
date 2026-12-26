import type { ImageStatistics } from '../shared/statistics'
import type { HdrStatistics } from '../shared/hdr-statistics'
import { DepthParentIntegrityError, FIT_EDIT_POLICY, isPreviewCancellation } from './preview-types'
import type {
  HdrStatisticsJob,
  HdrPixelJob,
  PreviewWorkerRequest,
  PreviewWorkerResponse,
  HdrFirstSurfaceProgress,
  PreviewWarmResult,
  HdrRawPreparation,
  WhiteBalanceSampleJob,
  PreviewAnalysisFrame,
  SdrDiagnosticsJob,
} from './preview-types'
import type { SampledWhiteBalanceProposal } from '../shared/white-balance-picker'
import type { CropPreparationJob, CropPreparationResult } from './processing/crop-preparation'
import type { CropPreviewJob } from './processing/crop-preview'
import type { DetailPreparationJob, DetailPreparationResult } from './processing/detail-preparation'
import type { DetailPreviewJob } from './processing/detail-preview'
import type { HdrCacheKernelKind } from '../renderer/src/preview/hdr-shader'
import type { HdrPixel } from '../shared/hdr-pixel'
import type { ProcessingMetadata, ProcessingOptions } from '../shared/lens'
import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { NativeRawOwner, type NativeRawExecutableResolver } from './native-raw-owner'
import { prepareNativeRawExecutable } from './native-raw-executable'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { constants, setPriority } from 'node:os'
import { fitBackingBytes } from '../shared/edited-view'
import type {
  FitReceipt,
  FullPreviewProcessor,
  FullPreviewResult,
  PreviewProcessor,
  PreviewResult,
  ThumbnailProcessor,
  ThumbnailResult,
} from './preview-types'

const workerShutdownGraceMs = 2_000

function validWarmResult(
  value: unknown,
  kernel: HdrCacheKernelKind | undefined,
): value is PreviewWarmResult {
  const result = value as Partial<PreviewWarmResult> | null
  const finiteDuration = (duration: unknown): duration is number =>
    typeof duration === 'number' && Number.isFinite(duration) && duration >= 0
  if (
    !result ||
    !['ready', 'unavailable', 'skipped'].includes(result.status ?? '') ||
    result.kernel !== kernel ||
    !finiteDuration(result.elapsedMs) ||
    !result.timings ||
    result.timings.totalMs !== result.elapsedMs ||
    (result.reason !== undefined && typeof result.reason !== 'string')
  )
    return false
  return (['wasmMs', 'tableMs', 'gpuMs'] as const).every((stage) =>
    result.timings![stage] === undefined
      ? result.status !== 'ready'
      : finiteDuration(result.timings![stage]),
  )
}

export class PreviewProcess implements PreviewProcessor, FullPreviewProcessor, ThumbnailProcessor {
  private child?: ChildProcess
  // A published Fit belongs to the interactive request even after the
  // native job completes. Only its matching disposal receipt makes this
  // worker idle again. A replacement child cannot inherit that pin.
  private fitLeases = new WeakMap<ChildProcess, string>()
  private retiring = new WeakMap<ChildProcess, Promise<void>>()
  private retirements = new Set<Promise<void>>()
  private nativeOwners = new WeakMap<ChildProcess, NativeRawOwner>()
  private workerCloses = new WeakMap<ChildProcess, Promise<void>>()
  private warming?: Promise<PreviewWarmResult>
  private lifecycle = 0
  private busy = false
  private converting = false
  private cooperativeJob?: { jobId: string; releaseFrame: boolean }
  private scratchBytes = 0
  get retainedMaskBytes() {
    return this.scratchBytes
  }

  /** Side-band display conversion never waits for the full-source queue.
   * Only the worker that owns the reduced texture may answer. */
  async redisplayFit(
    lease: string,
    fit: import('../shared/edited-view').FitDisplay,
    output?: string,
  ) {
    const child = this.child
    if (!child?.connected || this.converting) return
    const inline = output === undefined
    const pipe = inline ? child.stdio[4] : undefined
    const expected = inline ? fitBackingBytes(fit) : 0
    if (inline && (!fit.edit || !expected || !pipe || !('readable' in pipe) || !pipe.readable))
      return
    this.converting = true
    const id = randomBytes(16).toString('hex')
    return new Promise<HdrFirstSurfaceProgress | undefined>((resolve, reject) => {
      let received = 0
      let pixels: Uint8Array<ArrayBuffer> | undefined
      let receipt: Extract<FitReceipt, { status: 'interactive-fit' }> | undefined
      let done = false
      const cleanup = () => {
        done = true
        clearTimeout(timer)
        child.off('message', receive)
        child.off('exit', exited)
        child.off('disconnect', retire)
        pipe?.off('data', read)
        pipe?.off('close', retire)
      }
      const finish = (progress?: HdrFirstSurfaceProgress) => {
        cleanup()
        resolve(progress)
      }
      const exited = () => finish()
      // Only one conversion can own fd 4. The control receipt and final
      // bytes may arrive in either order; neither alone releases the owner.
      const joinFrame = () => {
        if (receipt && pixels && received === expected) finish({ ...receipt, pixels })
      }
      const read = (part: Buffer) => {
        if (received + part.length > expected) return retire()
        // A standalone backing cannot expose neighbouring IPC messages.
        // It is never published before every byte and the receipt arrive.
        pixels ??= Buffer.allocUnsafeSlow(expected)
        pixels.set(part, received)
        received += part.length
        joinFrame()
      }
      const receive = (response: PreviewWorkerResponse) => {
        if (response.type !== 'retargeted-fit' || response.id !== id) return
        const { progress } = response
        if (progress?.status !== 'interactive-fit') return received ? retire() : finish(progress)
        if (!inline && !progress.pixels) return finish({ ...progress, pixels: undefined })
        if (!inline || receipt || progress.pixels?.byteLength !== expected) return retire()
        receipt = progress
        joinFrame()
      }
      // Releasing the original texture does not acknowledge the independent
      // conversion. A late reply cannot discharge a retiring worker's bytes.
      const retire = () => {
        if (done) return
        cleanup()
        void this.retireChild(child, true).then(() => resolve(undefined), reject)
      }
      const timer = setTimeout(retire, Math.min(this.timeoutMs, 5000))
      pipe?.on('data', read)
      pipe?.once('close', retire)
      child.on('message', receive)
      child.once('exit', exited)
      child.once('disconnect', retire)
      try {
        child.send({ type: 'retarget-fit', lease, fit, output, id }, (error) => {
          if (error) retire()
        })
      } catch {
        retire()
      }
    }).finally(() => {
      this.converting = false
    })
  }
  async releaseFit(lease: string) {
    const child = this.child
    if (!child) {
      await Promise.all(this.retirements)
      return
    }
    if (!child.connected) return this.retireChild(child, false)
    await new Promise<void>((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        child.off('message', receive)
        child.off('exit', finish)
        resolve()
      }
      const receive = (response: PreviewWorkerResponse) => {
        if (response.type !== 'released-fit' || response.lease !== lease) return
        if (this.fitLeases.get(child) === lease) {
          this.fitLeases.delete(child)
          if (this.child === child) this.scheduleIdle()
        }
        finish()
      }
      // A send callback confirms delivery, not disposal. If the owner
      // stops answering, keep its charge through actual process exit.
      const retire = () => void this.retireChild(child, true).then(finish, reject)
      const timer = setTimeout(retire, Math.min(this.timeoutMs, workerShutdownGraceMs))
      child.on('message', receive)
      child.once('exit', finish)
      try {
        child.send({ type: 'release-fit', lease }, (error) => {
          if (error) retire()
        })
      } catch {
        retire()
      }
    })
  }
  private captureSession = false
  private idle?: ReturnType<typeof setTimeout>

  constructor(
    private workerPath = join(import.meta.dirname, 'preview-worker.js'),
    private timeoutMs = 90_000,
    private idleMs = 30_000,
    private nativeExecutable: NativeRawExecutableResolver = prepareNativeRawExecutable,
  ) {}

  prewarmHdr(kernel: HdrCacheKernelKind): Promise<PreviewWarmResult> {
    if (kernel !== 'linear64') return Promise.reject(new Error('Invalid HDR warm-up kernel.'))
    if (this.warming) return this.warming
    const warming = this.run<PreviewWarmResult>(
      'warmup',
      '',
      '',
      new AbortController().signal,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      kernel,
    ).finally(() => {
      if (this.warming === warming) {
        this.warming = undefined
      }
      this.scheduleIdle()
    })
    this.warming = warming
    return warming
  }

  private async waitForWarmup(signal: AbortSignal): Promise<number> {
    signal.throwIfAborted()
    const lifecycle = this.lifecycle
    // Warm-up failure is optional; the normal request still owns its fallback decision.
    const warming = this.warming
    if (warming) {
      let aborted: (() => void) | undefined
      try {
        await new Promise<void>((resolve, reject) => {
          aborted = () => reject(new Error('Preview generation cancelled.'))
          signal.addEventListener('abort', aborted, { once: true })
          void warming.then(
            () => resolve(),
            () => resolve(),
          )
        })
      } finally {
        if (aborted) signal.removeEventListener('abort', aborted)
      }
    }
    signal.throwIfAborted()
    if (lifecycle !== this.lifecycle) throw new Error('Preview generation cancelled.')
    return lifecycle
  }

  private scheduleIdle(): void {
    clearTimeout(this.idle)
    const child = this.child
    if (!child || this.busy || this.fitLeases.has(child)) return
    this.idle = setTimeout(() => {
      if (this.child === child && !this.busy) void this.retireChild(child, false)
    }, this.idleMs)
    this.idle.unref()
  }

  private launch(): ChildProcess {
    const require = createRequire(import.meta.url)
    const platform = process.platform === 'win32' ? 'win' : process.platform
    const runtimePackage = require.resolve(`node-${platform}-${process.arch}/package.json`)
    const executable = join(
      dirname(runtimePackage),
      'bin',
      process.platform === 'win32' ? 'node.exe' : 'node',
    )
    // Native libvips conflicts with Electron's exported GLib symbols on Linux.
    // A bundled Node binary keeps native decoding independent of Electron.
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.NODE_OPTIONS
    const child = fork(this.workerPath, [], {
      execPath: executable.replace('app.asar/', 'app.asar.unpacked/'),
      execArgv: [],
      // Electron and bundled Node can use different V8 wire versions.
      // Keep JSON IPC; never serialize a frame into it.
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc', FIT_EDIT_POLICY.memory ? 'pipe' : 'ignore'],
    })
    this.workerCloses.set(
      child,
      new Promise<void>((resolve) => child.once('close', () => resolve())),
    )
    child.stdout?.resume()
    child.stdio[4]?.on('error', () => void this.retireChild(child, true))
    // The serialized preview owner can keep a mip or native prefix between
    // requests. Count it until the child releases it, including on idle exit.
    child.on('message', (message: PreviewWorkerResponse) => {
      if (
        message?.type === 'mask-scratch' &&
        Number.isSafeInteger(message.ramBytes) &&
        message.ramBytes >= 0
      )
        this.scratchBytes = message.ramBytes
    })
    child.once('exit', () => {
      this.scratchBytes = 0
      if (this.child === child) this.child = undefined
    })
    return child
  }

  async process(path: string, output: string, signal: AbortSignal): Promise<PreviewResult> {
    return this.run<PreviewResult>('process', path, output, signal)
  }

  createWorker(): PreviewProcess {
    return new PreviewProcess(this.workerPath, this.timeoutMs, this.idleMs, this.nativeExecutable)
  }
  async prepare(
    path: string,
    output: string,
    signal: AbortSignal,
    fallback: boolean,
    seed?: PreviewResult,
  ): Promise<PreviewResult> {
    this.assertIdle()
    // Forced fallback cancellation must never kill a process with a live ExifTool child.
    if (fallback) await this.close()
    return this.run<PreviewResult>(
      'process',
      path,
      output,
      signal,
      undefined,
      undefined,
      undefined,
      fallback ? 'fallback' : 'embedded',
      seed,
    )
  }

  thumbnail(
    path: string,
    output: string,
    signal: AbortSignal,
    fallback = false,
  ): Promise<ThumbnailResult> {
    return this.run<ThumbnailResult>(
      fallback ? 'thumbnail-fallback' : 'thumbnail',
      path,
      output,
      signal,
    )
  }

  async inspect(path: string, signal: AbortSignal): Promise<ProcessingMetadata> {
    this.assertIdle()
    try {
      return await this.run<ProcessingMetadata>('metadata', path, '', signal)
    } finally {
      await this.close()
    }
  }

  async inspectCapture(
    path: string,
    signal: AbortSignal,
  ): Promise<import('../shared/capture-sequence').CaptureMetadata> {
    this.assertIdle()
    try {
      return await this.run<import('../shared/capture-sequence').CaptureMetadata>(
        'capture-metadata',
        path,
        '',
        signal,
      )
    } finally {
      await this.close()
    }
  }

  async inspectCaptures(
    paths: string[],
    signal: AbortSignal,
    beforeRead?: (index: number) => Promise<void>,
  ): Promise<import('../shared/capture-sequence').CaptureMetadata[]> {
    signal.throwIfAborted()
    this.assertIdle()
    this.captureSession = true
    try {
      const results: import('../shared/capture-sequence').CaptureMetadata[] = []
      for (let index = 0; index < paths.length; index++) {
        signal.throwIfAborted()
        await beforeRead?.(index)
        signal.throwIfAborted()
        results.push(
          await this.run<import('../shared/capture-sequence').CaptureMetadata>(
            'capture-metadata-session',
            paths[index],
            '',
            signal,
          ),
        )
      }
      signal.throwIfAborted()
      return results
    } finally {
      try {
        // The worker closes its retained ExifTool before the source lease ends.
        await this.close()
      } finally {
        this.captureSession = false
      }
    }
  }

  async decodeOutputProof(
    path: string,
    output: string,
    job: import('./export/proof-decode').OutputProofDecodeJob,
    signal: AbortSignal,
  ): Promise<import('./export/proof-decode').OutputProofDecoded> {
    this.assertIdle()
    return this.run('output-proof', path, output, signal, undefined, {
      width: job.width,
      height: job.height,
      sha256: '',
      outputProof: structuredClone(job),
    })
  }

  async renderFull(
    path: string,
    output: string,
    signal: AbortSignal,
    options?: ProcessingOptions,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
    preparation?: HdrRawPreparation,
  ): Promise<FullPreviewResult> {
    this.assertIdle(await this.waitForWarmup(signal))
    const result = await this.run<FullPreviewResult>(
      'full',
      path,
      output,
      signal,
      options,
      undefined,
      undefined,
      undefined,
      undefined,
      onFirstSurface,
      undefined,
      preparation,
    )
    // Preserve GPU shader compilation across nearby requests. CPU RAW processing has a
    // much larger WASM high-water mark; reclaim that process after its completed render.
    this.scheduleIdle()
    if (process.env.IRODORI_PREVIEW_DIAGNOSTICS) console.info('Full preview', result.diagnostics)
    return result
  }

  async renderSavedFit(
    path: string,
    output: string,
    signal: AbortSignal,
    options: ProcessingOptions,
    publish: (progress: HdrFirstSurfaceProgress) => Promise<void>,
    preparation: HdrRawPreparation,
  ) {
    this.assertIdle(await this.waitForWarmup(signal))
    const result = await this.run<{ savedFitComplete: true }>(
      'saved-fit',
      path,
      output,
      signal,
      options,
      undefined,
      undefined,
      undefined,
      undefined,
      publish,
      undefined,
      preparation,
    ).finally(() => this.scheduleIdle())
    if (!result.savedFitComplete) throw new Error('Missing saved Fit completion.')
  }

  async statistics(
    path: string,
    frame: { width: number; height: number; sha256: string },
    signal: AbortSignal,
  ): Promise<ImageStatistics> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<ImageStatistics>('statistics', path, '', signal, undefined, frame).finally(
      () => {
        this.scheduleIdle()
      },
    )
  }

  async sdrDiagnostics(
    path: string,
    frame: { width: number; height: number; sha256: string },
    job: SdrDiagnosticsJob,
    signal: AbortSignal,
  ): Promise<ImageStatistics & { mask: Uint8Array }> {
    this.assertIdle(await this.waitForWarmup(signal))
    try {
      const { mask: encoded, ...statistics } = await this.run<ImageStatistics & { mask: string }>(
        'statistics',
        path,
        '',
        signal,
        undefined,
        { width: frame.width, height: frame.height, sha256: frame.sha256, sdrDiagnostics: job },
      )
      const mask = Buffer.from(encoded, 'base64')
      if (mask.length !== job.size.width * job.size.height || mask.some((bits) => bits > 3))
        throw new Error('Invalid SDR diagnostic mask.')
      return { ...statistics, mask }
    } finally {
      this.scheduleIdle()
    }
  }

  async hdrStatistics(
    path: string,
    job: HdrStatisticsJob,
    signal: AbortSignal,
  ): Promise<HdrStatistics> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<HdrStatistics>('statistics', path, '', signal, undefined, {
      width: job.asset.width,
      height: job.asset.height,
      sha256: job.asset.sha256,
      hdr: job,
    }).finally(() => {
      this.scheduleIdle()
    })
  }

  async hdrPixel(path: string, job: HdrPixelJob, signal: AbortSignal): Promise<HdrPixel> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<HdrPixel>('pixel', path, '', signal, undefined, undefined, job).finally(() => {
      this.scheduleIdle()
    })
  }

  releaseFrame(): void {
    // A photo switch can request release just before aborting the current refinement.
    if (this.cooperativeJob) this.cooperativeJob.releaseFrame = true
    else if (!this.busy && this.child?.connected) this.child.send({ type: 'release' }, () => {})
  }

  async whiteBalanceSample(
    path: string,
    job: WhiteBalanceSampleJob,
    signal: AbortSignal,
  ): Promise<SampledWhiteBalanceProposal> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<SampledWhiteBalanceProposal>(
      'white-balance-sample',
      path,
      '',
      signal,
      undefined,
      {
        width: job.asset.width,
        height: job.asset.height,
        sha256: job.asset.sha256,
        whiteBalance: job,
      },
    ).finally(() => this.scheduleIdle())
  }

  async curveTone(path: string, job: import('./preview-types').CurveToneJob, signal: AbortSignal) {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<import('../shared/curve-tone').CurveTone>(
      'curve-tone',
      path,
      '',
      signal,
      undefined,
      {
        width: job.width,
        height: job.height,
        sha256: job.linear.sha256,
        curveTone: job,
      },
    ).finally(() => this.scheduleIdle())
  }

  /** Main-owned managed paths and admission only; never exposed as a renderer operation. */
  async renderPreparedFull(
    output: string,
    options: ProcessingOptions,
    signal: AbortSignal,
    backend: 'cpu' | 'gpu' | 'auto',
    preparedMaskStack?: import('./processing/prepared-mask-stack').PreparedMaskStackRequest,
  ): Promise<FullPreviewResult> {
    const frozen = structuredClone(options)
    const frozenStack = preparedMaskStack ? structuredClone(preparedMaskStack) : undefined
    if (!frozen.workingAsset) throw new Error('Missing prepared preview source.')
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<FullPreviewResult>(
      'prepared-full',
      frozen.workingAsset.path,
      output,
      signal,
      frozen,
      {
        width: frozen.workingAsset.width,
        height: frozen.workingAsset.height,
        sha256: frozen.workingAsset.sha256,
        preparedBackend: backend,
        preparedMaskStack: frozenStack,
      },
    ).finally(() => this.scheduleIdle())
  }

  /** Main-owned managed paths and admission only; never exposed as a renderer operation. */
  async prepareCropPreview(
    path: string,
    output: string,
    job: CropPreviewJob,
    signal: AbortSignal,
  ): Promise<FullPreviewResult> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<FullPreviewResult>('crop-preview', path, output, signal, undefined, {
      width: job.asset.width,
      height: job.asset.height,
      sha256: job.asset.sha256,
      cropPreview: structuredClone(job),
    }).finally(() => this.scheduleIdle())
  }

  /** Main-owned managed paths and admission only; never exposed as a renderer operation. */
  async prepareCrop(
    path: string,
    output: string,
    job: CropPreparationJob,
    signal: AbortSignal,
  ): Promise<CropPreparationResult> {
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<CropPreparationResult>('crop-working', path, output, signal, undefined, {
      width: job.asset.width,
      height: job.asset.height,
      sha256: job.asset.sha256,
      crop: structuredClone(job),
    }).finally(() => this.scheduleIdle())
  }

  /** Derived pixels use main-owned paths; no arbitrary-path renderer bridge is added. */
  async prepareDetail(
    path: string,
    output: string,
    job: DetailPreparationJob,
    signal: AbortSignal,
  ): Promise<DetailPreparationResult> {
    const frozen = structuredClone(job)
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<DetailPreparationResult>('detail-working', path, output, signal, undefined, {
      width: frozen.asset.width,
      height: frozen.asset.height,
      sha256: frozen.asset.sha256,
      detail: frozen,
    }).finally(() => this.scheduleIdle())
  }

  async prepareMaskStack(
    output: string,
    job: import('./processing/mask-stack-preparation').MaskStackPreparationJob,
    signal: AbortSignal,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
  ): Promise<import('./processing/mask-stack-preparation').MaskStackPreparationResult> {
    const frozen = structuredClone(job)
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<import('./processing/mask-stack-preparation').MaskStackPreparationResult>(
      'mask-stack-working',
      frozen.parent.asset.path,
      output,
      signal,
      undefined,
      {
        width: frozen.parent.asset.width,
        height: frozen.parent.asset.height,
        sha256: frozen.parent.asset.sha256,
        maskStack: frozen,
      },
      undefined,
      undefined,
      undefined,
      onFirstSurface,
    ).finally(() => this.scheduleIdle())
  }

  async prepareDetailPreview(
    path: string,
    output: string,
    job: DetailPreviewJob,
    signal: AbortSignal,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
  ): Promise<FullPreviewResult> {
    const frozen = structuredClone(job)
    this.assertIdle(await this.waitForWarmup(signal))
    return this.run<FullPreviewResult>(
      'detail-preview',
      path,
      output,
      signal,
      undefined,
      {
        width: frozen.asset.width,
        height: frozen.asset.height,
        sha256: frozen.asset.sha256,
        detailPreview: frozen,
      },
      undefined,
      undefined,
      undefined,
      onFirstSurface,
    ).finally(() => this.scheduleIdle())
  }

  private assertIdle(lifecycle = this.lifecycle) {
    if (lifecycle !== this.lifecycle) throw new Error('Preview generation cancelled.')
    if (this.busy || this.captureSession) throw new Error('The preview worker is busy.')
  }

  private async run<T>(
    mode: Extract<PreviewWorkerRequest, { path: string }>['type'],
    path: string,
    output: string,
    signal: AbortSignal,
    options?: ProcessingOptions,
    frame?: PreviewAnalysisFrame,
    pixel?: HdrPixelJob,
    importMode?: 'embedded' | 'fallback',
    importSeed?: PreviewResult,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
    kernel?: HdrCacheKernelKind,
    preparation?: HdrRawPreparation,
  ): Promise<T> {
    signal.throwIfAborted()
    clearTimeout(this.idle)
    if (this.busy || (this.captureSession && mode !== 'capture-metadata-session'))
      throw new Error('The preview worker is busy.')
    const rawRequest = mode === 'full' || mode === 'saved-fit'
    const job =
      mode === 'mask-stack-working' || mode === 'saved-fit'
        ? { jobId: randomBytes(16).toString('hex'), releaseFrame: false }
        : undefined
    this.cooperativeJob = job
    this.busy = true
    const lifecycle = this.lifecycle
    let child: ChildProcess | undefined
    let diagnostics = ''
    const diagnostic = (chunk: Buffer) => {
      diagnostics = (diagnostics + chunk.toString()).slice(-4000)
    }
    try {
      await Promise.all([...this.retirements])
      signal.throwIfAborted()
      if (lifecycle !== this.lifecycle) throw new Error('Preview generation cancelled.')
      child = this.child ??= this.launch()
      if (mode === 'process' && child.pid) {
        try {
          setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL)
        } catch {
          /* Scheduling remains cooperative on hosts without process priority support. */
        }
      }
      const worker = child
      worker.stderr?.on('data', diagnostic)
      return await new Promise<T>((resolve, reject) => {
        let cancelTimer: ReturnType<typeof setTimeout> | undefined
        const cleanup = () => {
          clearTimeout(timer)
          clearTimeout(cancelTimer)
          worker.off('message', message)
          worker.off('exit', exited)
          worker.off('disconnect', disconnected)
          worker.off('error', failed)
          signal.removeEventListener('abort', aborted)
        }
        let publication = Promise.resolve()
        let terminal = false
        let completed = false
        let finishing: Promise<void> | undefined
        let nativeOwner: NativeRawOwner | undefined
        const fail = (error: Error, force = true) => {
          if (completed || finishing) return
          terminal = true
          cleanup()
          // The specific child and any in-progress file offer keep ownership until both drain.
          // Never clear busy/reuse a still-preparing worker after a publication failure.
          finishing = Promise.allSettled([this.retireChild(worker, force), publication]).then(
            () => {
              completed = true
              reject(error)
            },
          )
        }
        const failed = (error: Error) => fail(error)
        const disconnected = () => failed(new Error('The preview worker disconnected. Try again.'))
        const sendJob = (request: Extract<PreviewWorkerRequest, { jobId: string }>) => {
          try {
            worker.send(request, (error) => {
              if (error) failed(error)
            })
          } catch (error) {
            failed(error instanceof Error ? error : new Error(String(error)))
          }
        }
        const message = (value: {
          type?: string
          jobId?: string
          stage?: string
          result?: T
          error?: string
          damagedDepthParent?: string
          missingDepthParent?: boolean
          progress?: HdrFirstSurfaceProgress
          nonce?: unknown
        }) => {
          if (
            terminal ||
            value?.type === 'mask-scratch' ||
            value?.type === 'retargeted-fit' ||
            value?.type === 'released-fit'
          )
            return
          // Source messages are authenticated by the RAW owner's nonce, not
          // by the cancellation ID of the surrounding saved-preview job.
          if (
            rawRequest &&
            (value.type === 'raw-source-request' || value.type === 'raw-source-reader-ready')
          ) {
            try {
              if (!nativeOwner) throw new Error('Unexpected native RAW request.')
              if (value.type === 'raw-source-request') nativeOwner.request(value.nonce)
              else nativeOwner.readerReady(value.nonce)
            } catch (error) {
              failed(error instanceof Error ? error : new Error(String(error)))
            }
            return
          }
          if (value?.jobId !== job?.jobId) return
          if (value.type === 'stage') {
            if (process.env.IRODORI_PREVIEW_DIAGNOSTICS) console.info('Preview stage', value.stage)
            return
          }
          if (value.type === 'first-surface') {
            if (!value.progress || !onFirstSurface) {
              failed(new Error('Unexpected first HDR surface progress.'))
              return
            }
            const progress = value.progress
            if ('lease' in progress && progress.lease) this.fitLeases.set(worker, progress.lease)
            publication = publication.then(() => {
              if (job && signal.aborted) {
                if ('lease' in progress && progress.lease) return this.releaseFit(progress.lease)
                return
              }
              return onFirstSurface(progress)
            })
            if (job)
              publication = publication.catch((error: unknown) => {
                if (!isPreviewCancellation(signal, error)) throw error
              })
            void publication.catch(failed)
            return
          }
          if (job) {
            const result = value.result
            const receipt = mode === 'saved-fit' ? 'saved-fit-cancelled' : 'mask-stack-cancelled'
            const cancelled = value.type === receipt && signal.aborted
            if (!cancelled && (value.type !== 'result' || !result)) {
              failed(new Error(value.error ?? 'Unexpected preview preparation response.'))
              return
            }
            // Either the job stopped or its result crossed the cancel in flight. Both
            // prove cleanup finished; neither permits reusing files still being offered.
            terminal = true
            clearTimeout(cancelTimer)
            void Promise.all([publication, nativeOwner?.finish()]).then(() => {
              if (finishing || completed) return
              if (!worker.connected || this.child !== worker) return disconnected()
              cleanup()
              completed = true
              if (signal.aborted || !result) reject(new Error('Preview generation cancelled.'))
              else resolve(result)
            }, failed)
            return
          }
          if (value.type !== 'result' && value.type !== 'error') {
            failed(new Error('Unexpected preview worker response.'))
            return
          }
          terminal = true
          void publication
            .then(async () => {
              if (finishing || completed) return
              signal.throwIfAborted()
              if (!value.result && (rawRequest || mode === 'warmup')) {
                if (
                  mode === 'full' &&
                  value.type === 'error' &&
                  value.damagedDepthParent &&
                  value.damagedDepthParent === options?.rawDepthParent?.key
                ) {
                  fail(
                    new DepthParentIntegrityError(
                      value.damagedDepthParent,
                      value.error ?? 'Damaged RAW parent.',
                      value.missingDepthParent === true,
                    ),
                  )
                  return
                }
                fail(new Error(value.error ?? 'Preview generation failed.'), mode !== 'warmup')
                return
              }
              await nativeOwner?.finish()
              if (finishing || completed) return
              signal.throwIfAborted()
              if (mode === 'warmup') {
                if (!validWarmResult(value.result, kernel)) {
                  fail(new Error('Invalid preview warm-up result.'))
                  return
                }
                if (value.result.status === 'unavailable') {
                  const result = value.result
                  cleanup()
                  // A failed LibRaw module promise is process-sticky. Drain this exact child
                  // before waking demand, without changing its existing lifecycle generation.
                  finishing = this.retireChild(worker, false).then(
                    () => {
                      completed = true
                      resolve(result)
                    },
                    (error: unknown) => {
                      completed = true
                      reject(error)
                    },
                  )
                  return
                }
              }
              cleanup()
              completed = true
              if (value.result) resolve(value.result)
              else reject(new Error(value.error ?? 'Preview generation failed.'))
            })
            .catch(failed)
        }
        const exited = (code: number | null) => {
          if (diagnostics) console.warn('Preview worker exited:', code, diagnostics)
          fail(new Error('The preview worker stopped. Try again.'))
        }
        const forceCancellation =
          rawRequest ||
          mode === 'mask-stack-working' ||
          mode === 'output-proof' ||
          mode === 'thumbnail-fallback' ||
          importMode === 'fallback'
        const aborted = () => {
          const error = new Error('Preview generation cancelled.')
          if (!job || this.child !== worker || !worker.connected)
            return fail(error, forceCancellation)
          if (terminal) return
          // Give a cooperative refinement the same grace as worker shutdown, never
          // extending the original deadline. A hung native call must still be reaped.
          cancelTimer = setTimeout(() => fail(error), workerShutdownGraceMs)
          sendJob({
            type: mode === 'saved-fit' ? 'cancel-saved-fit' : 'cancel-mask-stack',
            jobId: job.jobId,
          })
        }
        const timer = setTimeout(() => {
          fail(new Error('Preview generation timed out.'), forceCancellation)
        }, this.timeoutMs)
        worker.on('message', message)
        worker.once('exit', exited)
        if (job) worker.once('disconnect', disconnected)
        worker.once('error', failed)
        signal.addEventListener('abort', aborted, { once: true })
        if (preparation) {
          try {
            if (!rawRequest) throw new Error('Native RAW admission requires a full request.')
            const context = { ...preparation, nonce: randomBytes(16).toString('hex') }
            nativeOwner = new NativeRawOwner({
              worker,
              path,
              context,
              signal,
              executable: this.nativeExecutable,
              current: () =>
                this.lifecycle === lifecycle && this.child === worker && !finishing && !completed,
              failed,
            })
            // Registration precedes every native setup await and the initial full dispatch.
            this.nativeOwners.set(worker, nativeOwner)
          } catch (error) {
            failed(error instanceof Error ? error : new Error(String(error)))
            return
          }
        }
        if (job && mode === 'saved-fit') {
          if (!nativeOwner || !options) return failed(new Error('Missing saved Fit preparation.'))
          sendJob({
            type: mode,
            jobId: job.jobId,
            path,
            output,
            options,
            nativeRaw: nativeOwner.context,
          })
          return
        }
        if (job) {
          sendJob({
            type: 'mask-stack-working',
            jobId: job.jobId,
            path,
            output,
            frame: frame!,
          })
          return
        }
        worker.send(
          {
            type: mode,
            path,
            output,
            options,
            frame,
            pixel,
            importMode,
            importSeed,
            kernel,
            nativeRaw: nativeOwner?.context,
          },
          (error) => {
            if (error) failed(error)
          },
        )
      })
    } finally {
      child?.stderr?.off('data', diagnostic)
      this.busy = false
      this.cooperativeJob = undefined
      if (job?.releaseFrame) this.releaseFrame()
    }
  }

  private retireChild(child: ChildProcess, force: boolean): Promise<void> {
    if (this.child === child) this.child = undefined
    const retiring = this.retiring.get(child)
    if (retiring) {
      if (force && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      return retiring
    }
    const workerClosed =
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            const timer = setTimeout(() => child.kill('SIGKILL'), workerShutdownGraceMs)
            child.once('exit', () => {
              clearTimeout(timer)
              resolve()
            })
            if (force) child.kill('SIGKILL')
            else if (child.connected) child.send({ type: 'close' }, () => {})
            else child.kill()
          })
    const drained = Promise.all([
      workerClosed,
      this.workerCloses.get(child),
      this.nativeOwners.get(child)?.retire(),
    ]).then(() => undefined)
    this.retiring.set(child, drained)
    this.retirements.add(drained)
    void drained.then(
      () => this.retirements.delete(drained),
      () => this.retirements.delete(drained),
    )
    return drained
  }

  async close(force = false): Promise<void> {
    this.lifecycle++
    clearTimeout(this.idle)
    const child = this.child
    if (child) await this.retireChild(child, force)
    await Promise.all([...this.retirements])
  }
}

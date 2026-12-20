import { composeDepth } from './depth-blur/gpu'
import { initializeLibRaw } from './processing/decoders/libraw'
import { ExifTool, type Tags } from 'exiftool-vendored'
import { createHash } from 'node:crypto'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import sharp from 'sharp'
import { prepareHdrPipelines } from '../renderer/src/preview/hdr-pipelines'
import type { HdrCacheKernelKind } from '../renderer/src/preview/hdr-shader'
import {
  ADJUSTMENT_VERSION,
  adjustmentPixelKey,
  neutralAdjustments,
  srgbTransform,
  type WorkingFrame,
} from '../shared/adjustments'
import { captureMetadata, type CaptureMetadata } from '../shared/capture-sequence'
import type { PhotoMetadata } from '../shared/contracts'
import { prepareHdrRenderingTableData } from '../shared/hdr-rendering-tables'
import type { ProcessingMetadata, ProcessingOptions } from '../shared/lens'
import { appliedCorrections, authoredGainMap, automaticLensSettings } from '../shared/lens'
import { isHeicFilename } from '../shared/photo-formats'
import { frameByteLength, PREPARED_PROOF_VERSION } from '../shared/preview-frame'
import { imageStatistics } from '../shared/statistics'
import { identityMaskGeometry } from '../shared/mask-geometry'
import { retouchPixelIdentity } from '../shared/retouch-render'
import { retouchSourceKind, retouchSourceRequirement } from './retouch/eligibility'
import { prepareFirstSurfaceOrientationPipeline } from './gpu/hdr-first-surface'
import { createPointGpu } from './gpu/point-renderer'
import { RawGpuRenderer } from './gpu/raw-renderer'
import type { HdrRawSourceFactory } from './native-raw-source'
import type {
  FullPreviewResult,
  HdrRawPreparation,
  PreviewResult,
  PreviewStage,
  PreviewWarmResult,
  ThumbnailResult,
} from './preview-types'
import { rawDecoder } from './processing/decoders'
import { HEIC_RENDER_VERSION } from './processing/formats'
import { renderHdrHeic } from './processing/authored-hdr'
import { inspectHdrJpeg, renderHdrJpeg } from './processing/hdr-jpeg'
import { renderHdr } from './processing/hdr-processing'
import { LENS_RENDER_VERSION } from './processing/lens-correction'
import { processingMetadata } from './processing/metadata'
import { inspectHeic, rasterInput } from './processing/raster'
import { resolveWhiteBalance } from './processing/white-balance'
import { renderPreparedMaskPreview } from './processing/prepared-mask-preview'
import { composeRetouch, validateRetouchOpacity, validateRetouchRaster } from './processing/retouch'

type ExtractEmbedded = (tool: ExifTool, path: string, output: string) => Promise<void>
const extractEmbedded: ExtractEmbedded = async (tool, path, output) => {
  for (const extract of [tool.extractJpgFromRaw.bind(tool), tool.extractPreview.bind(tool)]) {
    try {
      await extract(path, output)
      // Metadata alone can succeed for a truncated JPEG. Decode to validate it.
      await sharp(output).resize(1, 1).toBuffer()
      return
    } catch {
      await rm(output, { force: true })
    }
  }
  throw new Error('No usable embedded preview')
}

export class PreviewEngine {
  private tool = new ExifTool({ maxProcs: 1, taskTimeoutMillis: 20_000 })

  private working?: { key: string; frame: WorkingFrame; sha256?: string; original: boolean }

  async prewarmHdr(kernel: HdrCacheKernelKind): Promise<PreviewWarmResult> {
    const started = performance.now()
    const timings: Partial<Record<'wasmMs' | 'tableMs' | 'gpuMs', number>> = {}
    const outcome = (status: PreviewWarmResult['status'], reason?: string): PreviewWarmResult => {
      const elapsedMs = performance.now() - started
      return { status, kernel, elapsedMs, timings: { ...timings, totalMs: elapsedMs }, reason }
    }
    if (kernel !== 'linear64') throw new Error('Invalid HDR warm-up kernel.')
    if (this.backend === 'cpu' || !this.gpu.mergeDevice) return outcome('skipped')
    try {
      const wasmStarted = performance.now()
      try {
        // Module initialization opens no photograph and creates no LibRaw decoder session.
        await initializeLibRaw()
      } finally {
        timings.wasmMs = performance.now() - wasmStarted
      }
      const tableStarted = performance.now()
      try {
        // Populate the existing bounded target cache; retain no additional packed table copy.
        prepareHdrRenderingTableData()
      } finally {
        timings.tableMs = performance.now() - tableStarted
      }
      const gpuStarted = performance.now()
      try {
        const { device } = await this.gpu.mergeDevice()
        await Promise.all([
          prepareHdrPipelines(device, { interactive: false }).pipelines,
          prepareFirstSurfaceOrientationPipeline(device),
        ])
      } finally {
        timings.gpuMs = performance.now() - gpuStarted
      }
      return outcome('ready')
    } catch (error) {
      return outcome('unavailable', error instanceof Error ? error.message : String(error))
    }
  }

  async inspectCapture(path: string, retainSession = false): Promise<CaptureMetadata> {
    if (this.tool.ended) this.tool = new ExifTool({ maxProcs: 1, taskTimeoutMillis: 20_000 })
    try {
      const tags = await this.tool.readRaw(path, { readArgs: ['-G1', '-n'] })
      return captureMetadata(tags as Record<string, unknown>, extname(path).slice(1))
    } finally {
      if (!retainSession) await this.tool.end()
    }
  }

  async inspect(path: string): Promise<ProcessingMetadata> {
    if (this.tool.ended) this.tool = new ExifTool({ maxProcs: 1, taskTimeoutMillis: 20_000 })
    try {
      const metadata = processingMetadata(
        { ...(await this.tool.readRaw(path, { readArgs: ['-G1', '-n'] }).catch(() => ({}))) },
        rawDecoder(path) ? undefined : [],
      )
      const decoder = rawDecoder(path)
      if (decoder) {
        const session = await decoder.open(path)
        try {
          metadata.whiteBalance = resolveWhiteBalance(session.metadata)
          metadata.hdrEligible = session.metadata.hdrEligible
        } finally {
          session.close()
        }
      } else {
        await this.tool.end()
        metadata.heic = await inspectHeic(path)
        metadata.hdrJpeg = await inspectHdrJpeg(path)
        metadata.hdrEligible = authoredGainMap(metadata)?.state === 'supported'
      }
      return metadata
    } finally {
      await this.tool.end()
    }
  }

  constructor(
    private extract: ExtractEmbedded = extractEmbedded,
    private backend = process.env.IRODORI_PREVIEW_BACKEND ?? 'auto',
    private gpu: Pick<RawGpuRenderer, 'render' | 'close' | 'releaseFrame'> &
      Partial<Pick<RawGpuRenderer, 'mergeDevice' | 'failure'>> = new RawGpuRenderer(),
  ) {
    sharp.concurrency(1)
    sharp.cache({ memory: 32, files: 0, items: 20 })
  }

  async thumbnail(path: string, output: string, fallback = false): Promise<ThumbnailResult> {
    const decoder = rawDecoder(path)
    // Never leave a previous RAW thumbnail's ExifTool child alive during synchronous WASM.
    if (isHeicFilename(path)) await this.tool.end()
    const raster = await rasterInput(path, 'thumbnail')
    let input = raster.input
    let source: PreviewResult['source'] = 'image'
    const embedded = join(output, 'embedded.jpg')
    try {
      if (decoder && fallback) {
        // Decoder work is confined to its separate process. End ExifTool before
        // synchronous WASM work so forced cancellation cannot orphan a subprocess.
        await this.tool.end()
        const session = await decoder.open(path)
        try {
          const decoded = session.display(true)
          input = sharp(decoded.data, {
            raw: { width: decoded.width, height: decoded.height, channels: 3 },
          })
          source = 'decoded'
        } finally {
          session.close()
        }
      } else if (decoder) {
        if (this.tool.ended) this.tool = new ExifTool({ maxProcs: 1, taskTimeoutMillis: 20_000 })
        try {
          await this.extract(this.tool, path, embedded)
          input = sharp(embedded)
          const details = await input.metadata()
          if (!details.orientation) {
            // Read orientation only; review does not inspect sensor data or
            // extract photographic metadata from every discovered original.
            const tags = await this.tool
              .readRaw(path, { readArgs: ['-Orientation', '-n'] })
              .catch(() => ({}))
            const orientation = Number((tags as Record<string, unknown>).Orientation)
            // Apply the orientation in the thumbnail pipeline, avoiding a second
            // full-size JPEG encode merely to attach an orientation tag.
            // Sharp mirrors before an explicit rotation; mirrored orientations
            // therefore use the inverse angle of its automatic EXIF rotation.
            const rotation = [0, 0, 0, 180, 180, 270, 90, 90, 270][orientation]
            if (rotation !== undefined) {
              input = input.rotate(rotation)
              if ([2, 4, 5, 7].includes(orientation)) input = input.flop()
            }
          }
          source = 'embedded'
        } catch {
          return { state: 'needs-fallback' }
        }
      }
      let thumbnail: Buffer
      try {
        thumbnail = await input
          .autoOrient()
          .toColourspace('srgb')
          .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer()
      } catch (error) {
        if (decoder && !fallback && source === 'embedded') return { state: 'needs-fallback' }
        throw error
      }
      await writeFile(join(output, 'thumb.jpg'), thumbnail)
      // The lightweight worker deliberately keeps its ExifTool process warm.
      return { state: 'ready', source, heic: raster.heic }
    } finally {
      await rm(embedded, { force: true })
    }
  }

  async process(
    path: string,
    output: string,
    modeOrSignal?: AbortSignal | 'embedded' | 'fallback',
    seed?: PreviewResult,
  ): Promise<PreviewResult> {
    const importMode = typeof modeOrSignal === 'string' ? modeOrSignal : undefined
    const started = performance.now(),
      cpu = process.cpuUsage()
    const timings: Record<string, number> = {}
    if (this.tool.ended) this.tool = new ExifTool({ maxProcs: 1, taskTimeoutMillis: 20_000 })
    const tags: Tags = seed ? {} : await this.tool.read(path).catch(() => ({}))
    const rawTags = seed
      ? {}
      : await this.tool.readRaw(path, { readArgs: ['-G1', '-n'] }).catch(() => ({}))
    const capture =
      seed?.captureMetadata ??
      captureMetadata(rawTags as Record<string, unknown>, extname(path).slice(1))
    const processing =
      seed?.processing ?? processingMetadata({ ...rawTags }, rawDecoder(path) ? undefined : [])
    timings.metadata = performance.now() - started
    const sensorStarted = performance.now()
    if (rawDecoder(path) && !seed) {
      const session = await rawDecoder(path)!.open(path)
      try {
        processing.whiteBalance = resolveWhiteBalance(session.metadata)
        processing.hdrEligible = session.metadata.hdrEligible
      } finally {
        session.close()
      }
    } else if (!rawDecoder(path) && !seed) {
      await this.tool.end()
      processing.hdrJpeg = await inspectHdrJpeg(path)
    }
    timings.sensorMetadata = performance.now() - sensorStarted
    const raster = await rasterInput(path, 'browse')
    let input = raster.input
    let source: PreviewResult['source'] = 'image'
    let nativeDimensions: { width: number; height: number } | undefined
    if (raster.heic) {
      processing.heic = raster.heic
      nativeDimensions = { width: raster.heic.width, height: raster.heic.height }
    }
    if (!rawDecoder(path) && !seed)
      processing.hdrEligible = authoredGainMap(processing)?.state === 'supported'
    const embedded = join(output, 'embedded.jpg')
    try {
      if (rawDecoder(path)) {
        try {
          if (importMode === 'fallback') throw new Error('Decoder fallback requested.')
          await this.extract(this.tool, path, embedded)
          input = sharp(embedded)
          const details = await input.metadata()
          // An extracted JPEG may omit the source's orientation metadata.
          if (!details.orientation && typeof tags.Orientation === 'number') {
            input = sharp(await input.withMetadata({ orientation: tags.Orientation }).toBuffer())
          }
          source = 'embedded'
        } catch {
          if (importMode === 'embedded')
            return {
              needsFallback: true,
              metadata: photographicMetadata(
                tags,
                Number(tags.ImageWidth),
                Number(tags.ImageHeight),
              ),
              source: 'embedded',
              processing,
              captureMetadata: capture,
            }
          // Finish ExifTool before synchronous RAW work, so forced decoder
          // cancellation cannot leave its subprocess behind.
          await this.tool.end()
          const session = await rawDecoder(path)!.open(path)
          try {
            const { width, height, flip } = session.dimensions
            nativeDimensions = flip & 4 ? { width: height, height: width } : { width, height }
            const decoded = session.display(true)
            input = sharp(decoded.data, {
              raw: { width: decoded.width, height: decoded.height, channels: 3 },
            })
            source = 'decoded'
          } finally {
            session.close()
          }
        }
      }
      timings.source = performance.now() - started - timings.metadata - timings.sensorMetadata
      const details = await input.metadata()
      const rotated = details.orientation !== undefined && details.orientation >= 5
      const width = nativeDimensions?.width ?? Number(tags.ImageWidth ?? details.width)
      const height = nativeDimensions?.height ?? Number(tags.ImageHeight ?? details.height)
      const metadata: PhotoMetadata = seed
        ? { ...seed.metadata, ...nativeDimensions }
        : {
            width: source !== 'decoded' && rotated ? height : width,
            height: source !== 'decoded' && rotated ? width : height,
            camera: text(tags.Model),
            lens: text(tags.LensModel ?? tags.LensID),
            capturedAt: tags.DateTimeOriginal?.toString(),
            aperture: tags.FNumber ? `f/${tags.FNumber}` : undefined,
            shutter: tags.ExposureTime ? `${tags.ExposureTime} s` : undefined,
            iso: text(tags.ISO),
            focalLength: text(tags.FocalLength),
          }
      const normalized = input.autoOrient().toColourspace('srgb')
      await normalized
        .clone()
        .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toFile(join(output, 'preview.jpg'))
      await normalized
        .clone()
        .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toFile(join(output, 'thumb.jpg'))
      timings.assets =
        performance.now() - started - timings.metadata - timings.sensorMetadata - timings.source
      const usage = process.cpuUsage(cpu)
      return {
        metadata,
        source,
        processing,
        captureMetadata: capture,
        preparation: {
          timings,
          cpuMicros: usage.user + usage.system,
          rssBytes: process.memoryUsage().rss,
        },
      }
    } finally {
      await rm(embedded, { force: true })
    }
  }

  /** A later explicit request may retry after a terminal owner has drained.
   * Healthy owners and their prepared sources remain reusable. */
  private renewFailedGpu() {
    if (this.gpu.failure) {
      this.gpu.close()
      this.gpu = new RawGpuRenderer()
    }
  }

  /** Render an admitted derived source without reopening its original or decoding a camera JPEG. */
  async renderPreparedFull(
    output: string,
    options: ProcessingOptions,
    backend: 'cpu' | 'gpu' | 'auto' = this.backend as 'cpu' | 'gpu' | 'auto',
    preparedMaskStack?: import('./processing/prepared-mask-stack').PreparedMaskStackRequest,
    signal = new AbortController().signal,
  ): Promise<FullPreviewResult> {
    if (!options.workingAsset || options.crop || !['gpu', 'auto'].includes(backend))
      throw new Error('Invalid prepared preview request.')
    if (preparedMaskStack)
      return renderPreparedMaskPreview(output, options, preparedMaskStack, signal)
    this.renewFailedGpu()
    if (options.workingAsset.hdr) this.releaseFrame()
    const frame = options.workingAsset.hdr
      ? await renderHdr(options.workingAsset.path, output, options, this.gpu, backend)
      : await this.renderFull(options.workingAsset.path, output, undefined, options)
    return {
      ...frame,
      diagnostics: frame.diagnostics
        ? { ...frame.diagnostics, proofBackend: frame.diagnostics.proofBackend ?? 'gpu' }
        : undefined,
      preparedProofVersion: PREPARED_PROOF_VERSION,
      renderId: `${frame.renderId}-${PREPARED_PROOF_VERSION}-${options.workingAsset.sha256}`,
    }
  }

  async renderFull(
    path: string,
    output: string,
    onStage?: (stage: PreviewStage) => void,
    options?: ProcessingOptions,
    onFirstSurface?: (progress: import('./preview-types').HdrFirstSurfaceProgress) => Promise<void>,
    rawSource?: HdrRawSourceFactory,
    rawPreparation?: HdrRawPreparation,
  ): Promise<FullPreviewResult> {
    this.renewFailedGpu()
    if (this.backend === 'cpu' || process.env.IRODORI_PREVIEW_BACKEND === 'cpu')
      throw new Error('The CPU preview override was retired. Use the shared GPU stages.')

    if (options?.crop)
      throw new Error('Crop geometry requires a prepared preview variant before rendering.')
    const repairs = options?.retouch
    if (options && repairs?.length && !options.workingAsset && !retouchSourceKind(path, options))
      throw new Error(retouchSourceRequirement)
    if (options?.workingOnly && authoredGainMap(options.metadata)?.state === 'supported')
      return options.metadata.heic
        ? renderHdrHeic(path, output, options)
        : renderHdrJpeg(path, output, options)
    if (rawDecoder(path) || options?.metadata.mergeMaster) {
      options ??= {
        metadata: await this.inspect(path),
        settings: automaticLensSettings,
        revision: 0,
      }
      onStage?.('unpack')
      this.releaseFrame()
      return renderHdr(
        path,
        output,
        options,
        this.gpu,
        this.backend,
        onFirstSurface,
        rawSource,
        rawPreparation,
      )
    }
    const started = performance.now()
    const timings: Record<string, number> = {}
    const retouchIdentity = retouchPixelIdentity(repairs)
    const workingKey = JSON.stringify([
      path,
      options?.metadata.lensProfile.identity,
      options?.metadata.whiteBalance?.identity,
      options?.settings,
      ...retouchIdentity,
      ...(options?.depthBlur ? [options.depthBlur.edit] : []),
    ])
    const adjustments = options?.adjustments ?? neutralAdjustments
    const retained = this.working?.key === workingKey ? this.working : undefined,
      selected = options?.workingAsset
    if (repairs?.length && !retained) this.working = undefined
    let working: WorkingFrame | undefined,
      workingSha256: string | undefined,
      original = false
    if (retained) {
      if (
        selected &&
        retained.frame.width === selected.width &&
        retained.frame.height === selected.height &&
        retained.frame.data.byteLength === selected.byteLength &&
        JSON.stringify(retained.frame.transform) === JSON.stringify(selected.transform)
      ) {
        retained.sha256 ??= createHash('sha256')
          .update(
            new Uint8Array(
              retained.frame.data.buffer,
              retained.frame.data.byteOffset,
              retained.frame.data.byteLength,
            ),
          )
          .digest('hex')
        if (retained.sha256 === selected.sha256) {
          working = retained.frame
          workingSha256 = retained.sha256
          original = retained.original
        }
      } else if (!selected && retained.original) {
        working = retained.frame
        workingSha256 = retained.sha256
        original = true
      }
    }
    if (!working && options?.workingAsset) {
      const asset = options.workingAsset
      if (
        asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
        asset.byteLength > 512 * 1024 ** 2 ||
        (await stat(asset.path)).size !== asset.byteLength
      )
        throw new Error('Invalid working preview size.')
      const bytes = await readFile(asset.path)
      if (
        asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
        bytes.byteLength !== asset.byteLength ||
        createHash('sha256').update(bytes).digest('hex') !== asset.sha256
      )
        throw new Error('The working preview is damaged.')
      working = {
        data: new Float32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength / 4),
        width: asset.width,
        height: asset.height,
        transform: asset.transform,
        maskGeometry: asset.maskGeometry,
      }
      workingSha256 = asset.sha256
    }
    const backend = 'gpu' as const
    const renderRaster = async (source: WorkingFrame) => {
      source.maskGeometry ??= identityMaskGeometry(source.width, source.height)
      const converter = await createPointGpu(
        source.width * 64,
        { ...adjustments, maskGeometry: source.maskGeometry },
        undefined,
        false,
        true,
        64,
        0,
        undefined,
        { domain: 'raster', preserveAlpha: true, transform: source.transform },
      )
      const data = Buffer.alloc(source.width * source.height * 4)
      try {
        for (let top = 0; top < source.height; top += 64) {
          const strip = source.data.subarray(top * source.width * 4, (top + 64) * source.width * 4)
          const rendered = await converter.render(strip, top * source.width)
          rendered.data.copy(data, top * source.width * 4)
        }
      } finally {
        await converter.close()
      }
      return data
    }
    if (working) {
      timings.reusedWorking = 1
    } else {
      const input = (await rasterInput(path, 'full')).input.autoOrient()
      const dimensions = await input.metadata()
      if (repairs?.length) validateRetouchRaster(dimensions)
      if (frameByteLength(dimensions.width, dimensions.height) * 4 > 512 * 1024 ** 2)
        throw new Error('This photo exceeds the floating-point preview memory limit.')
      const { data, info } = await input
        .toColourspace('scrgb')
        .ensureAlpha()
        .raw({ depth: 'float' })
        .toBuffer({ resolveWithObject: true })
      frameByteLength(info.width, info.height)
      working = {
        data: new Float32Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength / 4),
        width: info.width,
        height: info.height,
        transform: srgbTransform,
      }
      if (repairs?.length) {
        if (dimensions.hasAlpha) validateRetouchOpacity(working.data)
        onStage?.('gpu')
        await composeRetouch(
          working,
          repairs,
          options?.retouchAdmission,
          new AbortController().signal,
        )
      }
      await composeDepth(working, options?.depthBlur, options?.depthAdmission)
      original = true
    }
    const frame = {
      data: await renderRaster(working),
      width: working.width,
      height: working.height,
    }
    if (working.data.byteLength <= 384 * 1024 ** 2)
      this.working = { key: workingKey, frame: working, sha256: workingSha256, original }
    const byteLength = frameByteLength(frame.width, frame.height)
    if (frame.data.byteLength !== byteLength)
      throw new Error('The decoder returned an incomplete pixel buffer.')
    const cacheStarted = performance.now()
    onStage?.('cache')
    let linear: FullPreviewResult['linear']
    if (options?.prepareLinear) {
      const bytes = Buffer.from(
        working.data.buffer,
        working.data.byteOffset,
        working.data.byteLength,
      )
      await writeFile(join(output, 'linear.f32'), bytes)
      linear = {
        byteLength: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        transform: working.transform,
        maskGeometry: working.maskGeometry,
      }
      if (this.working?.frame === working) this.working.sha256 = linear.sha256
    }
    const sha256 = createHash('sha256').update(frame.data).digest('hex')
    await writeFile(join(output, 'full.rgba'), frame.data)
    const placeholder = await sharp(frame.data, {
      raw: { width: frame.width, height: frame.height, channels: 4 },
    })
      .resize({ width: 96, height: 96, fit: 'inside', withoutEnlargement: true })
      .withIccProfile('srgb')
      .png()
      .toBuffer()
    await writeFile(join(output, 'placeholder.png'), placeholder)
    timings.cacheMs = performance.now() - cacheStarted
    timings.totalMs = performance.now() - started
    return {
      linear,
      maskGeometry: working.maskGeometry,
      adjustments,
      width: frame.width,
      height: frame.height,
      format: 'rgba8-srgb',
      byteLength,
      sha256,
      renderId:
        'raster-display-referred-v2' +
        (options?.metadata.heic || isHeicFilename(path) ? `-${HEIC_RENDER_VERSION}` : '') +
        '-' +
        ADJUSTMENT_VERSION +
        '-' +
        adjustmentPixelKey(adjustments) +
        JSON.stringify(options?.metadata.whiteBalance?.identity ?? null) +
        (options &&
        Object.values(appliedCorrections(options.metadata.lensProfile, options.settings)).some(
          Boolean,
        )
          ? `-${LENS_RENDER_VERSION}`
          : '') +
        (options?.depthBlur
          ? '-' + createHash('sha256').update(JSON.stringify(options.depthBlur.edit)).digest('hex')
          : '') +
        (retouchIdentity.length
          ? '-' + createHash('sha256').update(JSON.stringify(retouchIdentity)).digest('hex')
          : ''),
      settingsRevision: options?.revision ?? 0,
      appliedCorrections: options
        ? appliedCorrections(options.metadata.lensProfile, options.settings)
        : undefined,
      placeholderBytes: placeholder.byteLength,
      diagnostics: { backend, timings },
    }
  }

  async statistics(path: string, frame: { width: number; height: number; sha256: string }) {
    const length = frameByteLength(frame.width, frame.height)
    if ((await stat(path)).size !== length) throw new Error('Invalid statistics frame.')
    const data = await readFile(path)
    if (
      data.byteLength !== length ||
      createHash('sha256').update(data).digest('hex') !== frame.sha256
    )
      throw new Error('Damaged statistics frame.')
    return imageStatistics(data)
  }

  releaseFrame(): void {
    this.working = undefined
    this.gpu.releaseFrame()
  }

  async close(): Promise<void> {
    this.working = undefined
    this.gpu.close()
    await this.tool.end()
  }
}

function photographicMetadata(tags: Tags, width: number, height: number): PhotoMetadata {
  const rotated = typeof tags.Orientation === 'number' && tags.Orientation >= 5
  return {
    width: rotated ? height : width,
    height: rotated ? width : height,
    camera: text(tags.Model),
    lens: text(tags.LensModel ?? tags.LensID),
    capturedAt: tags.DateTimeOriginal?.toString(),
    aperture: tags.FNumber ? `f/${tags.FNumber}` : undefined,
    shutter: tags.ExposureTime ? `${tags.ExposureTime} s` : undefined,
    iso: text(tags.ISO),
    focalLength: text(tags.FocalLength),
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined
}

import { readWorkingStrips } from '../working-assets'
import { isUpscaled } from '../../shared/upscaling'
import { composeDepth } from '../depth-blur/gpu'
import { open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { rasterInput } from '../processing/raster'
import { neutralAdjustments, srgbTransform } from '../../shared/adjustments'
import { creativeColorActive, prepareCreativeColor } from '../../shared/creative-color'
import { preparedToneCurves } from '../../shared/tone-curves'
import { croppedMaskGeometry, identityMaskGeometry } from '../../shared/mask-geometry'
import { hasLocalMasks, localMaskAllocationBytes } from '../../shared/masks-gpu'
import { CROP_GEOMETRY_VERSION, cropGeometry, identityCrop } from '../../shared/crop'
import { CROP_FILTER_VERSION } from '../../shared/crop-filter'
import { exportGeometry } from '../../shared/export'
import { outputSharpeningMode } from '../../shared/output-sharpening'
import { hasMaskedTexture } from '../../shared/masked-texture'
import {
  exportInputMemoryPlan,
  exportRenderMemoryPlan,
  ExportResourceError,
  exportSdrEncodePlan,
  requireExportAllocation,
  validateExportAdmission,
} from '../../shared/export-resources'
import type { HdrWorkingAsset } from '../../shared/hdr'
import { encodeHdr, hdrAdjustmentMatrix } from '../../shared/hdr'
import { frameByteLength } from '../../shared/preview-frame'
import { validateRetouchExportPolicy } from './retouch-policy'
import type { ManagedImageBytes } from '../../shared/resource-policy'
import { cropFrameReader } from '../processing/crop-frame'
import { prepareCropWorkingAsset } from '../processing/crop-preparation'
import { resolveDetailSettings } from '../processing/detail-identity'
import { readRasterWorking } from '../processing/detail-preview'
import { readHdrStrips } from '../processing/hdr-processing'
import { spatialExecutionBackend } from '../processing/spatial-backend'
import {
  composeRetouch,
  validateRetouchOpacity,
  validateRetouchRaster,
} from '../processing/retouch'
import { openPreparedMaskReader } from '../processing/prepared-mask-reader'
import { croppedWorkingIdentity, workingSourceIdentity } from '../working-assets'
import { preparedPointAllocationBytes } from '../gpu/point-renderer'
import { halfFloat } from './codec'
import { validateExportCropPolicy } from './crop-policy'
import { prepareExportDetailStage } from './detail'
import {
  exportDetailPolicy,
  matchesExportWorkingAsset,
  validateExportDetailPolicy,
} from './detail-policy'
import { createExportGpu } from './gpu'
import { resizeLinearGpu } from './resize'
import { exportResizePolicy, validateExportResizePolicy } from './resize-policy'
import { outputSharpeningMemoryPlan, sharpenOutputRenditions } from './output-sharpening'
import { validateExportOutputSharpeningPolicy } from './output-sharpening-policy'
import { validateExportTexturePolicy } from './texture-policy'
import { prepareExportTextureInputs, type ExportTextureInputs } from './texture'
import type {
  ExportCropDiagnostics,
  ExportDetailDiagnostics,
  ExportDiagnostics,
  ExportRenderJob,
} from './types'

/** Read and validate one strip ahead while native GPU computation is in flight. */
async function* exportStrips(path: string, asset: HdrWorkingAsset) {
  const iterator = readHdrStrips(path, asset)[Symbol.asyncIterator]()
  const next = () =>
    iterator.next().then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    )
  let pending = next()
  try {
    while (true) {
      const item = await pending
      if ('error' in item) throw item.error
      if (item.result.done) break
      pending = next()
      yield item.result.value
    }
  } finally {
    await pending
    await iterator.return(undefined)
  }
}

/** Neutral native-size output stays packed; resize/output filtering uses bounded linear scratch. */
export async function exportRenditions(
  job: ExportRenderJob,
  makeGpu = createExportGpu,
  onSdrReady?: (
    rgb: Buffer,
    geometry: ReturnType<typeof exportGeometry>,
    concurrent?: ManagedImageBytes,
  ) => Promise<Buffer>,
) {
  job = structuredClone(job)
  validateExportTexturePolicy(job)
  validateExportCropPolicy(job)
  validateExportDetailPolicy(job)
  validateExportResizePolicy(job)
  validateExportOutputSharpeningPolicy(job)
  if (isUpscaled(job.source.processing.upscaling) && !job.workingGrid)
    throw new Error('The committed working grid was not prepared.')
  const started = performance.now()
  const mode = process.env.IRODORI_EXPORT_BACKEND ?? 'auto'
  if (!['auto', 'gpu'].includes(mode)) throw new Error('Invalid export renderer backend.')
  if (job.hdr && !job.source.hdr) throw new Error('HDR export requires a supported HDR source.')
  const outputMode = outputSharpeningMode(job.options),
    outputSharpening = outputMode !== 'off',
    a = { ...(job.source.processing.adjustments ?? neutralAdjustments) },
    repairs = job.source.processing.retouch,
    textureActive = hasMaskedTexture(a),
    detailControls = resolveDetailSettings(job.workingGrid ? {} : job.source.processing),
    cropSettings = structuredClone(
      job.workingGrid ? identityCrop : (job.source.processing.crop ?? identityCrop),
    ),
    cropAdmission = job.cropAdmission ? structuredClone(job.cropAdmission) : undefined,
    admission =
      job.codecAdmission ??
      job.outputSharpeningAdmission ??
      job.detailAdmission ??
      cropAdmission ??
      job.resizeAdmission ??
      job.preparedMaskStack?.admission ??
      job.primaryPreparedMaskStack?.admission,
    uncroppedAsset = job.source.processing.workingAsset?.hdr,
    channels = job.hdr ? 6 : 3
  if (detailControls.active && !job.detailAdmission)
    throw new Error('Noise reduction/detail export requires a frozen resource admission.')
  validateRetouchExportPolicy(job)
  if (repairs?.length && !admission)
    throw new Error('Retouch export requires a frozen resource admission.')
  if (admission) validateExportAdmission(admission)
  if (textureActive && !admission)
    throw new Error('Texture export requires frozen resource admission.')
  for (const request of [job.preparedMaskStack, job.primaryPreparedMaskStack]) {
    if (
      request &&
      admission &&
      (JSON.stringify(admission.policy) !== JSON.stringify(request.admission.policy) ||
        admission.reservation.ramBytes !== request.admission.reservation.ramBytes ||
        admission.reservation.vramBytes !== request.admission.reservation.vramBytes)
    )
      throw new Error('Prepared mask consumption requires one coherent frozen resource admission.')
  }
  if (job.primaryPreparedMaskStack && !job.preparedMaskStack && !textureActive)
    throw new Error('An authored primary requires its prepared HDR content partner.')
  if (job.source.hdr && !uncroppedAsset) throw new Error('HDR working asset was not prepared.')
  if (job.primaryPreparedMaskStack && !uncroppedAsset?.source.display)
    throw new Error('Only authored HDR consumes an independently prepared SDR primary.')
  const needsPrimary = !job.source.hdr || Boolean(uncroppedAsset?.source.display),
    primaryLease = job.source.hdr ? job.primaryWorkingAsset : job.workingAsset,
    cachedPrimary = job.workingGrid?.primary
      ? { asset: job.workingGrid.primary, detailSource: undefined }
      : needsPrimary && primaryLease && matchesExportWorkingAsset(job.source, primaryLease, true)
        ? primaryLease
        : undefined
  const readInput = async () => {
    if (cachedPrimary) {
      if (admission)
        requireExportAllocation(
          exportInputMemoryPlan(cachedPrimary.asset.width, cachedPrimary.asset.height, admission),
        )
      const frame = await readRasterWorking(cachedPrimary.asset, new AbortController().signal)
      return {
        data: Buffer.from(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength),
        info: { width: frame.width, height: frame.height },
      }
    }
    const { input, heic } = await rasterInput(job.source.path, 'export', admission)
    const decoder = input.autoOrient()
    let checkOpacity = false
    if ((admission && !heic) || repairs?.length) {
      const info = await decoder.metadata()
      if (repairs?.length) {
        validateRetouchRaster(info)
        checkOpacity = info.hasAlpha
      }
      if (admission)
        requireExportAllocation(exportInputMemoryPlan(info.width!, info.height!, admission))
    }
    const decoded = await decoder
      .toColourspace('scrgb')
      .ensureAlpha()
      .raw({ depth: 'float' })
      .toBuffer({ resolveWithObject: true })
    if (checkOpacity)
      validateRetouchOpacity(
        new Float32Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength / 4),
      )
    return decoded
  }
  const filteredPrimary = Boolean(cachedPrimary?.detailSource),
    input = needsPrimary && !filteredPrimary ? await readInput() : undefined
  const sourceWidth = uncroppedAsset?.width ?? cachedPrimary?.asset.width ?? input!.info.width,
    sourceHeight = uncroppedAsset?.height ?? cachedPrimary?.asset.height ?? input!.info.height,
    crop = cropGeometry({ width: sourceWidth, height: sourceHeight }, cropSettings),
    { width, height } = crop
  a.maskGeometry = job.workingGrid
    ? (uncroppedAsset?.maskGeometry ?? cachedPrimary?.asset.maskGeometry)
    : croppedMaskGeometry(
        uncroppedAsset?.maskGeometry ??
          cachedPrimary?.asset.maskGeometry ??
          identityMaskGeometry(sourceWidth, sourceHeight),
        crop,
      )
  const maskBytes = hasLocalMasks(a) ? localMaskAllocationBytes(a, { width, height }) : 0
  if (frameByteLength(sourceWidth, sourceHeight) * 4 > 512 * 1024 ** 2)
    throw new Error('This photo exceeds the floating-point export memory limit.')
  if (
    uncroppedAsset &&
    input &&
    (input.info.width !== sourceWidth || input.info.height !== sourceHeight)
  )
    throw new Error('HDR primary geometry mismatch.')
  if (
    cachedPrimary &&
    (cachedPrimary.asset.width !== sourceWidth || cachedPrimary.asset.height !== sourceHeight)
  )
    throw new Error('Cached primary geometry mismatch.')
  let base = input
    ? new Float32Array(input.data.buffer, input.data.byteOffset, input.data.byteLength / 4)
    : undefined
  const region = job.inspection?.bounds ?? { x: 0, y: 0, width, height }
  if (
    ![region.x, region.y, region.width, region.height].every(Number.isSafeInteger) ||
    region.x < 0 ||
    region.y < 0 ||
    region.width < 1 ||
    region.height < 1 ||
    region.x + region.width > width ||
    region.y + region.height > height
  )
    throw new Error('Invalid inspection extraction bounds.')
  const geometry = job.inspection
      ? { width: job.inspection.width, height: job.inspection.height }
      : exportGeometry(region.width, region.height, job.options.size),
    original = geometry.width === region.width && geometry.height === region.height,
    packed = original && !outputSharpening,
    pixels = geometry.width * geometry.height
  if (
    ![geometry.width, geometry.height].every((v) => Number.isSafeInteger(v) && v > 0) ||
    (job.inspection && (geometry.width > region.width || geometry.height > region.height))
  )
    throw new Error('Invalid inspection resolution; enlargement is unavailable.')
  if (!crop.identity && !cropAdmission)
    throw new Error('Crop export requires a frozen resource admission.')
  const originalInputBytes = input?.data.buffer.byteLength ?? 0,
    predictedInputBytes =
      originalInputBytes +
      (filteredPrimary
        ? cachedPrimary!.asset.byteLength
        : detailControls.active && base
          ? sourceWidth * sourceHeight * 16
          : 0),
    memory = admission
      ? exportRenderMemoryPlan(
          {
            width,
            height,
            outWidth: geometry.width,
            outHeight: geometry.height,
            hdr: job.hdr,
            sourceHdr: Boolean(uncroppedAsset),
            gpuAllowed: true,
            authoredHdr: Boolean(uncroppedAsset?.source.display),
            creative: creativeColorActive(prepareCreativeColor(a)),
            curves: !preparedToneCurves(a.curves).identity,
            maskBytes,
            outputSharpening,
            inputBytes: predictedInputBytes,
          },
          admission,
        )
      : undefined
  if (!original && !job.resizeAdmission)
    throw new Error('GPU export resize requires frozen resource admission.')
  if (!original && !job.resizePolicy)
    throw new Error(
      'GPU export resize requires the current frozen resize policy. Its files were preserved.',
    )
  if (memory) {
    requireExportAllocation(memory.cpu)
    if (!original) requireExportAllocation(memory.resizeGpu)
    if (outputSharpening)
      outputSharpeningMemoryPlan(
        geometry.width,
        geometry.height,
        channels,
        job.outputSharpeningAdmission!,
        memory.retainedBytes,
      )
  }
  // Source filtering/cropping retires before rendition buffers and the converter are allocated.
  const admitted = admission
    ? {
        policy: admission.policy,
        reservation: {
          ramBytes: admission.reservation.ramBytes + predictedInputBytes,
          vramBytes: admission.reservation.vramBytes,
        },
      }
    : undefined
  const cropDiagnostics: ExportCropDiagnostics | undefined = crop.identity
    ? undefined
    : {
        geometry: crop,
        geometryVersion: CROP_GEOMETRY_VERSION,
        filterVersion: crop.pixelAligned ? 'native-copy-v1' : CROP_FILTER_VERSION,
      }
  let asset = uncroppedAsset,
    workingPath = job.source.processing.workingAsset?.path
  const detailDiagnostics: ExportDetailDiagnostics | undefined = detailControls.active
    ? { policy: { ...exportDetailPolicy } }
    : undefined
  if (repairs?.length && base && !cachedPrimary)
    await composeRetouch(
      { width: sourceWidth, height: sourceHeight, data: base },
      repairs,
      admission,
      new AbortController().signal,
    )
  if (job.source.processing.depthBlur && base && !cachedPrimary)
    await composeDepth(
      { width: sourceWidth, height: sourceHeight, data: base },
      job.source.processing.depthBlur,
      admission,
    )
  if (detailControls.active) {
    const admission = job.detailAdmission!,
      reserve = (otherBytes: number) => ({
        policy: admission.policy,
        reservation: {
          ramBytes: admission.reservation.ramBytes + otherBytes,
          vramBytes: admission.reservation.vramBytes,
        },
      }),
      signal = new AbortController().signal
    if (asset) {
      const prepared = await prepareExportDetailStage(
        job,
        'working',
        {
          ...job.source.processing.workingAsset!,
          hdr: asset,
        },
        reserve(base?.buffer.byteLength ?? 0),
        signal,
      )
      asset = prepared.asset!.hdr!
      workingPath = prepared.asset!.path
      detailDiagnostics!.working = prepared.diagnostics
    }
    if (base || (needsPrimary && filteredPrimary)) {
      const prepared = await prepareExportDetailStage(
        job,
        'primary',
        filteredPrimary
          ? cachedPrimary!.asset
          : {
              data: base!,
              width: sourceWidth,
              height: sourceHeight,
              transform: srgbTransform,
            },
        reserve(0),
        signal,
      )
      base = prepared.frame!.data
      detailDiagnostics!.primary = prepared.diagnostics
    }
  }
  if (!crop.identity && asset) {
    const result = await prepareCropWorkingAsset(
      workingPath!,
      {
        asset,
        settings: cropSettings,
        backend: spatialExecutionBackend(mode, 'crop'),
        ...admitted!,
        reservation: {
          ramBytes: admitted!.reservation.ramBytes,
          vramBytes: admitted!.reservation.vramBytes,
        },
      },
      join(job.directory, 'crop-working.f32'),
      new AbortController().signal,
    )
    asset = result.asset
    workingPath = result.path
    cropDiagnostics!.working = {
      backend: result.backend,
      adapter: result.adapter,
      fallback: result.fallback,
      memory: result.memory,
      cpuTiles: result.cpuTiles,
      gpuTiles: result.gpuTiles,
      precisionRecoveryTiles: result.precisionRecoveryTiles,
    }
  }
  let textureInputs: ExportTextureInputs | undefined
  if (
    textureActive &&
    (!job.preparedMaskStack || (asset?.source.display && !job.primaryPreparedMaskStack))
  ) {
    const upstream = workingSourceIdentity(
        job.source.photo.id,
        job.source.processing,
        Boolean(uncroppedAsset),
      ),
      primaryUpstream = workingSourceIdentity(job.source.photo.id, job.source.processing, false)
    textureInputs = await prepareExportTextureInputs(
      job,
      {
        asset,
        workingPath,
        base,
        sourceWidth,
        sourceHeight,
        crop,
        cropSettings,
        adjustments: a,
        admission: admission!,
        workingIdentity: croppedWorkingIdentity(
          (asset ? detailDiagnostics?.working?.key : detailDiagnostics?.primary?.key) ?? upstream,
          crop,
        ),
        primaryIdentity: croppedWorkingIdentity(
          detailDiagnostics?.primary?.key ?? primaryUpstream,
          crop,
        ),
      },
      new AbortController().signal,
    )
    job.preparedMaskStack = textureInputs.working
    job.primaryPreparedMaskStack = textureInputs.primary
  }
  if (job.preparedMaskStack && asset?.source.display && !job.primaryPreparedMaskStack)
    throw new Error('Prepared authored HDR requires its independently prepared SDR primary.')
  const rgb = Buffer.alloc(pixels * 3),
    half = job.hdr ? new Uint16Array(pixels * 4) : undefined
  const linearPath = join(job.directory, 'rendition.f32'),
    linear = packed ? undefined : await open(linearPath, 'wx')
  let contentHeadroom = 1.01
  const quantize = (data: Float32Array, top: number) => {
    for (let i = 0; i < data.length / channels; i++) {
      const dest = top * geometry.width + i
      for (let c = 0; c < 3; c++) {
        rgb[dest * 3 + c] = Math.round(
          encodeHdr(Math.max(0, Math.min(1, data[i * channels + c]))) * 255,
        )
        if (half) {
          const value = Math.max(0, Math.min(10, data[i * channels + 3 + c]))
          contentHeadroom = Math.max(contentHeadroom, value)
          half[dest * 4 + c] = halfFloat(value)
        }
      }
      if (half) half[dest * 4 + 3] = 0x3c00
    }
  }
  const accept = async (data: Float32Array<ArrayBuffer>, top: number) => {
    if (packed) quantize(data, top)
    else {
      // Preserve full-photo coordinates during GPU rendering; only completed rows are extracted.
      const rows = data.length / (width * channels)
      for (let row = 0; row < rows; row++) {
        const y = top + row
        if (y < region.y || y >= region.y + region.height) continue
        const values = data.subarray(
          (row * width + region.x) * channels,
          (row * width + region.x + region.width) * channels,
        )
        const bytes = Buffer.from(values.buffer, values.byteOffset, values.byteLength)
        let offset = 0
        while (offset < bytes.length) {
          const { bytesWritten } = await linear!.write(
            bytes,
            offset,
            bytes.length - offset,
            (y - region.y) * region.width * channels * 4 + offset,
          )
          if (!bytesWritten) throw new Error('Cannot write export rendition.')
          offset += bytesWritten
        }
      }
    }
  }
  let adapter: string | undefined
  let converter: Awaited<ReturnType<typeof createExportGpu>> | undefined
  let gpuInitializeMs: number, gpuPeakBytes: number
  let gpuTilesMs = 0,
    gpuPackingMs = 0
  let primary: ReturnType<typeof cropFrameReader> | undefined
  let preparedReader: Awaited<ReturnType<typeof openPreparedMaskReader>> | undefined
  let primaryPreparedReader: Awaited<ReturnType<typeof openPreparedMaskReader>> | undefined
  let earlyPrimary: Promise<Buffer> | undefined
  try {
    if (job.preparedMaskStack) {
      const stack = job.preparedMaskStack.stack,
        upstream = workingSourceIdentity(
          job.source.photo.id,
          job.source.processing,
          Boolean(uncroppedAsset),
        ),
        parentIdentity = croppedWorkingIdentity(
          (asset ? detailDiagnostics?.working?.key : detailDiagnostics?.primary?.key) ?? upstream,
          crop,
        ),
        parentAsset = asset
          ? {
              ...stack.parent.asset,
              path: workingPath!,
              width,
              height,
              byteLength: asset.byteLength,
              sha256: asset.sha256,
              hdr: asset,
              maskGeometry: a.maskGeometry,
            }
          : {
              ...stack.parent.asset,
              width,
              height,
              byteLength: width * height * 16,
              transform: srgbTransform,
              hdr: undefined,
              maskGeometry: a.maskGeometry,
            }
      preparedReader = await openPreparedMaskReader(
        job.preparedMaskStack,
        {
          parent: { identity: parentIdentity, asset: parentAsset },
          adjustments: a,
          domain: asset ? (asset.source.display ? 'authored-hdr' : 'scene-linear') : 'raster',
          whiteBalance: asset
            ? (hdrAdjustmentMatrix(a, asset.whiteBalance) ?? undefined)
            : undefined,
          transform: parentAsset.transform,
        },
        new AbortController().signal,
        memory
          ? memory.retainedBytes + memory.gpuWorkBytes
          : sourceWidth * sourceHeight * 16 + pixels * 3 + width * 64 * 40,
      )
    }
    if (job.primaryPreparedMaskStack) {
      const stack = job.primaryPreparedMaskStack.stack,
        upstream = workingSourceIdentity(job.source.photo.id, job.source.processing, false),
        parentIdentity = croppedWorkingIdentity(detailDiagnostics?.primary?.key ?? upstream, crop),
        parentAsset = {
          ...stack.parent.asset,
          width,
          height,
          byteLength: width * height * 16,
          transform: srgbTransform,
          hdr: undefined,
          maskGeometry: a.maskGeometry,
        }
      primaryPreparedReader = await openPreparedMaskReader(
        job.primaryPreparedMaskStack,
        {
          parent: { identity: parentIdentity, asset: parentAsset },
          adjustments: a,
          domain: 'raster',
          transform: srgbTransform,
        },
        new AbortController().signal,
        (memory
          ? memory.retainedBytes + memory.gpuWorkBytes
          : sourceWidth * sourceHeight * 16 + pixels * 3 + width * 64 * 40) +
          (preparedReader?.workRamBytes ?? 0),
      )
    }
    primary = textureInputs?.rasterParent
      ? {
          geometry: crop,
          transform: srgbTransform,
          diagnostics: textureInputs.primaryCrop!,
          memory: textureInputs.primaryCrop?.memory,
          strips: readWorkingStrips(textureInputs.rasterParent, new AbortController().signal),
        }
      : base
        ? cropFrameReader(
            { data: base, width: sourceWidth, height: sourceHeight, transform: srgbTransform },
            {
              settings: cropSettings,
              backend: spatialExecutionBackend(mode, 'crop'),
              admission:
                admission && memory
                  ? {
                      policy: admission.policy,
                      reservation: {
                        ramBytes:
                          admission.reservation.ramBytes +
                          memory.retainedBytes +
                          memory.gpuWorkBytes +
                          (preparedReader?.workRamBytes ?? 0) +
                          (primaryPreparedReader?.workRamBytes ?? 0) -
                          base.buffer.byteLength,
                        vramBytes:
                          admission.reservation.vramBytes +
                          memory.gpuBuffers.totalBytes +
                          (preparedReader
                            ? preparedPointAllocationBytes(
                                width * 64,
                                packed,
                                job.hdr,
                                Boolean(asset?.source.display),
                              )
                            : 0),
                      },
                    }
                  : admitted,
            },
            new AbortController().signal,
          )
        : undefined
    {
      try {
        if (memory && !memory.gpuAccepted)
          throw new ExportResourceError('GPU export exceeds the frozen managed image budgets.')
        const initializeStarted = performance.now()
        converter = await makeGpu(
          width * 64,
          a,
          asset ? (hdrAdjustmentMatrix(a, asset.whiteBalance) ?? undefined) : undefined,
          job.hdr,
          packed,
          64,
          packed && job.hdr && !asset?.source.display && !preparedReader ? pixels : 0,
          preparedReader
            ? Math.min(
                memory?.gpuLimitBytes ?? preparedReader.gpuLimitBytes,
                preparedReader.gpuLimitBytes,
                primaryPreparedReader?.gpuLimitBytes ?? preparedReader.gpuLimitBytes,
              )
            : memory?.gpuLimitBytes,
          {
            domain: asset ? (asset.source.display ? 'authored-hdr' : 'scene-linear') : 'raster',
            primary: Boolean(asset?.source.display),
            preparedPoint: Boolean(preparedReader),
            edgeAdmission: admission
              ? {
                  policy: admission.policy,
                  reservation: {
                    ramBytes:
                      admission.reservation.ramBytes +
                      (memory?.retainedBytes ?? 0) +
                      (memory?.gpuWorkBytes ?? 0) +
                      (preparedReader?.workRamBytes ?? 0) +
                      (primaryPreparedReader?.workRamBytes ?? 0),
                    vramBytes: admission.reservation.vramBytes,
                  },
                }
              : undefined,
          },
        )
        gpuInitializeMs = performance.now() - initializeStarted
        gpuPeakBytes = converter.peakBytes
        adapter = converter.adapter
        let top = 0
        for await (const strip of asset ? exportStrips(workingPath!, asset) : primary!.strips) {
          const authored = asset && primary ? await primary.strips.next() : undefined
          if (authored && (authored.done || authored.value.length !== strip.length))
            throw new Error('HDR cropped primary geometry mismatch.')
          const tileStarted = performance.now()
          if (
            !(strip.buffer instanceof ArrayBuffer) ||
            (authored && !(authored.value.buffer instanceof ArrayBuffer))
          )
            throw new Error('Invalid GPU input strip.')
          const legacyPixels = new Float32Array(strip.buffer, strip.byteOffset, strip.length)
          let rendered: Awaited<ReturnType<typeof converter.render>>
          if (preparedReader) {
            if (!converter.renderPrepared)
              throw new Error('Prepared point consumption is unavailable.')
            const prepared = await preparedReader.read(legacyPixels, top * width)
            const primaryLegacy = authored
              ? new Float32Array(
                  authored.value.buffer as ArrayBuffer,
                  authored.value.byteOffset,
                  authored.value.length,
                )
              : undefined
            const preparedPrimary =
              primaryPreparedReader && primaryLegacy
                ? await primaryPreparedReader.read(primaryLegacy, top * width)
                : undefined
            rendered = await converter.renderPrepared(
              legacyPixels,
              prepared.pixels,
              prepared.union,
              top * width,
              preparedPrimary && primaryLegacy
                ? {
                    legacy: primaryLegacy,
                    prepared: preparedPrimary.pixels,
                    union: preparedPrimary.union,
                  }
                : undefined,
            )
          } else {
            rendered = await converter.render(
              legacyPixels,
              top * width,
              authored
                ? new Float32Array(
                    authored.value.buffer as ArrayBuffer,
                    authored.value.byteOffset,
                    authored.value.length,
                  )
                : undefined,
            )
          }
          gpuTilesMs += performance.now() - tileStarted
          const packingStarted = performance.now()
          if (packed) {
            const words = new Uint32Array(
              rendered.data.buffer,
              rendered.data.byteOffset,
              rendered.data.byteLength / 4,
            )
            // Intersect once per strip, rather than dividing and testing
            // the ROI for every decoded pixel in a full-size publication.
            const lastRow = Math.min(top + strip.length / (4 * width), region.y + region.height)
            const stride = job.hdr && !converter.hdrDeferred ? 3 : 1
            for (let y = Math.max(top, region.y); y < lastRow; y++) {
              let src = ((y - top) * width + region.x) * stride
              let dest = (y - region.y) * region.width
              for (let x = 0; x < region.width; x++, src += stride, dest++) {
                const packed = words[src]
                rgb[dest * 3] = packed & 255
                rgb[dest * 3 + 1] = (packed >>> 8) & 255
                rgb[dest * 3 + 2] = (packed >>> 16) & 255
                if (half && stride === 3) {
                  const rg = words[src + 1],
                    ba = words[src + 2]
                  half[dest * 4] = rg & 65535
                  half[dest * 4 + 1] = rg >>> 16
                  half[dest * 4 + 2] = ba & 65535
                  half[dest * 4 + 3] = ba >>> 16
                }
              }
            }
            contentHeadroom = Math.max(contentHeadroom, rendered.headroom)
          } else
            await accept(
              new Float32Array(
                rendered.data.buffer,
                rendered.data.byteOffset,
                rendered.data.byteLength / 4,
              ),
              top,
            )
          top += strip.length / (width * 4)
          gpuPackingMs += performance.now() - packingStarted
        }
        if (converter.hdrDeferred) {
          const concurrent =
              admission && memory
                ? {
                    ramBytes:
                      admission.reservation.ramBytes + memory.retainedBytes + memory.gpuWorkBytes,
                    vramBytes: admission.reservation.vramBytes + converter.peakBytes,
                  }
                : undefined,
            earlyAccepted =
              !admission ||
              !concurrent ||
              exportSdrEncodePlan(geometry.width, geometry.height, {
                policy: admission.policy,
                reservation: concurrent,
              }).accepted
          if (earlyAccepted) earlyPrimary = onSdrReady?.(rgb, geometry, concurrent)
          // A later GPU failure drains this encoding before retiring the failed attempt.
          void earlyPrimary?.catch(() => {})
          for (let top = 0; top < height; top += 64) {
            const count = width * Math.min(64, height - top),
              started = performance.now()
            const rendered = await converter.finishHdr(top * width, count)
            gpuTilesMs += performance.now() - started
            const packingStarted = performance.now()
            const words = new Uint32Array(
              rendered.data.buffer,
              rendered.data.byteOffset,
              rendered.data.byteLength / 4,
            )
            for (let i = 0; i < count; i++) {
              const dest = top * width + i,
                rg = words[i * 3 + 1],
                ba = words[i * 3 + 2]
              half![dest * 4] = rg & 65535
              half![dest * 4 + 1] = rg >>> 16
              half![dest * 4 + 2] = ba & 65535
              half![dest * 4 + 3] = ba >>> 16
            }
            contentHeadroom = Math.max(contentHeadroom, rendered.headroom)
            gpuPackingMs += performance.now() - packingStarted
          }
        }
        if (asset && primary && !(await primary.strips.next()).done)
          throw new Error('Unexpected HDR primary rows.')
        preparedReader?.finish()
        primaryPreparedReader?.finish()
      } catch (error) {
        await earlyPrimary?.catch(() => {})
        earlyPrimary = undefined
        throw error
      } finally {
        try {
          await converter?.close()
        } finally {
          await primary?.strips.return(undefined)
          if (cropDiagnostics && primary)
            cropDiagnostics.primary = { ...primary.diagnostics, memory: primary.memory }
        }
      }
    }
  } finally {
    try {
      await linear?.close()
    } finally {
      try {
        await preparedReader?.close()
      } finally {
        await primaryPreparedReader?.close()
      }
    }
  }
  const renderMs = performance.now() - started
  const resizeStarted = performance.now()
  let resizeDiagnostics: Pick<
    NonNullable<ExportDiagnostics['resize']>,
    'renderer' | 'adapter' | 'gpuMemoryBytes' | 'peakCachedRows'
  > = {}
  const outputPath = join(job.directory, 'output-sharpening.f32')
  let outputFile: Awaited<ReturnType<typeof open>> | undefined,
    outputDiagnostics: ExportDiagnostics['outputSharpening'],
    resizeMs: number,
    outputSharpeningMs = 0
  try {
    if (!original) {
      if (outputSharpening) outputFile = await open(outputPath, 'wx')
      const resizeAdmission = job.resizeAdmission!
      resizeDiagnostics = await resizeLinearGpu(
        linearPath,
        region.width,
        region.height,
        geometry.width,
        geometry.height,
        channels,
        outputFile
          ? async (data, y) => {
              const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
              let offset = 0
              while (offset < bytes.byteLength) {
                const { bytesWritten } = await outputFile!.write(
                  bytes,
                  offset,
                  bytes.byteLength - offset,
                  y * geometry.width * channels * 4 + offset,
                )
                if (!bytesWritten) throw new Error('Cannot write output sharpening rendition.')
                offset += bytesWritten
              }
            }
          : quantize,
        {
          policy: resizeAdmission.policy,
          reservation: {
            ramBytes: resizeAdmission.reservation.ramBytes + memory!.retainedBytes,
            vramBytes: resizeAdmission.reservation.vramBytes,
          },
        },
      )
      await outputFile?.close()
      outputFile = undefined
    }
    resizeMs = performance.now() - resizeStarted
    if (outputMode !== 'off') {
      const filterStarted = performance.now()
      const filtered = await sharpenOutputRenditions(
        original ? linearPath : outputPath,
        geometry.width,
        geometry.height,
        channels,
        outputMode,
        job.outputSharpeningAdmission!,
        memory!.retainedBytes,
        (data, top, rendition) => {
          for (let i = 0; i < data.length / 4; i++) {
            const dest = top * geometry.width + i
            for (let c = 0; c < 3; c++) {
              if (rendition === 'sdr')
                rgb[dest * 3 + c] = Math.round(
                  encodeHdr(Math.max(0, Math.min(1, data[i * 4 + c]))) * 255,
                )
              else {
                const value = Math.max(0, Math.min(10, data[i * 4 + c]))
                contentHeadroom = Math.max(contentHeadroom, value)
                half![dest * 4 + c] = halfFloat(value)
              }
            }
            if (rendition === 'hdr') half![dest * 4 + 3] = 0x3c00
          }
        },
      )
      outputDiagnostics = { ...filtered, policy: { ...job.outputSharpeningPolicy! } }
      outputSharpeningMs = performance.now() - filterStarted
    }
  } finally {
    await outputFile?.close()
    if (outputSharpening && !original) await rm(outputPath, { force: true })
  }
  return {
    rgb,
    half,
    sourceGeometry: job.workingGrid?.source ?? {
      width: sourceWidth,
      height: sourceHeight,
      maskGeometry: uncroppedAsset?.maskGeometry ?? cachedPrimary?.asset.maskGeometry,
    },
    geometry,
    contentHeadroom,
    earlyPrimary,
    diagnostics: {
      workingGrid: job.workingGrid?.diagnostics,
      crop: cropDiagnostics,
      detail: detailDiagnostics,
      preparedMaskStack: preparedReader?.identity,
      outputSharpening: outputDiagnostics,
      resize: original
        ? undefined
        : {
            policy: { ...(job.resizePolicy ?? exportResizePolicy) },
            input: { width, height },
            output: { ...geometry },
            enlarged: geometry.width > width || geometry.height > height,
            ...resizeDiagnostics,
          },
      renderer: 'gpu' as const,
      adapter,
      rendererFallback: undefined,
      renderMs,
      resizeMs,
      outputSharpeningMs,
      gpuInitializeMs,
      gpuTilesMs,
      gpuPackingMs,
      gpuPeakBytes,
      memory,
      sourcePreparation: !job.source.hdr && cachedPrimary ? ('preview-cache' as const) : undefined,
    },
  }
}

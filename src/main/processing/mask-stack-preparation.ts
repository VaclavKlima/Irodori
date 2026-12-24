import { createHash } from 'node:crypto'
import { open, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { AdjustmentParameters, DisplayTransform } from '../../shared/adjustments'
import type { DetailAdmission } from '../../shared/detail-resources'
import { validateExportAdmission } from '../../shared/export-resources'
import { textureGridFits } from '../../shared/texture-grid'
import { hasMaskAdjustments, maskCapabilities, type PreparedMaskCoverage } from '../../shared/masks'
import { maskEdgeMemoryPlan } from '../../shared/mask-edges'
import { activeNativeMaskEdges } from '../mask-edges/native'
import { maskCoverageNodes, validateMaskCoverageSize } from '../../shared/masks-gpu'
import {
  hasMaskedTexture,
  maskedTextureKey,
  pointOnlyMaskAdjustments,
} from '../../shared/masked-texture'
import { preparedMaskReaderMemory } from './prepared-mask-reader'
import {
  createOrderedPointGpu,
  type OrderedPrefix,
  type TexturePointJob,
} from '../gpu/masked-texture-point.mjs'
import { validateWorkingAsset } from '../working-assets'
import { writeHdrStrip } from './write-hdr-strip'
import { FIT_REDISPLAY_RESERVE, textureFitsWithDisplay } from '../preview-types'
import {
  PREPARED_MASK_STACK_CONSUMED,
  PREPARED_MASK_STACK_GRID_POLICY,
  PREPARED_MASK_STACK_POLICY,
  preparedMaskStackContext,
  preparedMaskStackKey,
  validatePreparedMaskStack,
  type PreparedMaskStack,
  type PreparedMaskStackParent,
  type PreparedMaskStackRequest,
} from './prepared-mask-stack'

export interface MaskStackPreparationJob {
  readonly parent: PreparedMaskStackParent
  readonly adjustments: AdjustmentParameters
  readonly domain: 'raster' | 'scene-linear' | 'authored-hdr'
  readonly transform?: DisplayTransform
  readonly whiteBalance?: readonly number[]
  readonly admission: DetailAdmission
  readonly interactiveFit?: {
    viewport: import('../../shared/edited-view').FitViewport
    originalSha256: string
    revision: number
    /** A cold RAW or Detail job already supplied the visible Fit. */
    primeOnly?: true
    /** A complete native rendition is already cached. Reopen just its editable input. */
    fitOnly?: true
  }
}
export interface MaskStackPreparationResult {
  readonly request?: PreparedMaskStackRequest
  readonly skipped: boolean
  readonly adapter?: string
  readonly textureJobs: number
  readonly reusedPrefix?: boolean
  readonly reusedField?: boolean
  readonly timings?: Record<string, number>
  readonly memory?: { readonly ramBytes: number; readonly gpuBytes: number }
}
const digest = (data: ArrayBufferView) =>
  createHash('sha256')
    .update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    .digest('hex')
/** Private to a single serialized preview worker. Never shared with export or another source. */
export interface MaskPreviewScratch {
  parent?: string
  field?: { key: string; sha256: string; data: Float32Array<ArrayBuffer> }
  prefix?: { key: string; pixels: OrderedPrefix }
  edges?: Map<string, PreparedMaskCoverage>
  fit?: MaskFitSession
}

/** One unedited, post-crop linear mip. No view, display target, edit result
 * or native input buffer is retained. Projected edges have their own grid. */
export interface MaskFitSession {
  key: string
  pixels?: Float32Array<ArrayBuffer>
  edges: Map<string, PreparedMaskCoverage>
}

/** Managed image payloads that survive the request, including cooperative
 * cancellation. No temporary GPU or file buffers survive the terminal. */
export function retainedMaskBytes(scratch?: MaskPreviewScratch) {
  const prefix = scratch?.prefix?.pixels
  const fit = scratch?.fit
  let bytes =
    (scratch?.field?.data.byteLength ?? 0) +
    (prefix ? prefix.data.byteLength + prefix.union.byteLength : 0) +
    (fit?.pixels?.byteLength ?? 0) +
    (fit?.key.length ?? 0) * 2
  for (const cache of [scratch?.edges, fit?.edges])
    if (cache) for (const plane of cache.values()) bytes += plane.pngBase64.length * 2 + 512
  return bytes
}

function edgeWorkingSet(
  asset: PreparedMaskStackParent['asset'],
  adjustments: AdjustmentParameters,
  admission: DetailAdmission,
) {
  const geometry = adjustments.maskGeometry ?? asset.maskGeometry
  const edges = activeNativeMaskEdges(adjustments).filter((mask) => !mask.preparedCoverage)
  if (!edges.length) return 0
  const plan = maskEdgeMemoryPlan(
    geometry?.canonicalWidth ?? asset.width,
    geometry?.canonicalHeight ?? asset.height,
    edges,
    admission,
  )
  return plan.accepted ? plan.ownRam : Infinity
}

/** The next request can have a different frozen reservation. Recompute the
 * reader plus the actual point-only edge stage before lending it a field. */
export function rasterProofSpare(
  asset: PreparedMaskStackParent['asset'],
  adjustments: AdjustmentParameters,
  admission: DetailAdmission,
) {
  const { workRamBytes } = preparedMaskReaderMemory(asset, adjustments)
  return (
    admission.policy.ram.effectiveBytes -
    admission.reservation.ramBytes -
    workRamBytes -
    asset.width * asset.height * 12 -
    edgeWorkingSet(asset, pointOnlyMaskAdjustments(adjustments), admission)
  )
}

/** Complete native crop preparation. Every root sees its complete preceding spatial/point prefix.
 * No output is published until the immutable source and the final receipt validate.
 */
export async function prepareMaskStack(
  outputDirectory: string,
  input: MaskStackPreparationJob,
  signal: AbortSignal,
  scratch?: MaskPreviewScratch,
  preview?: (
    readParent: () => Promise<Float32Array<ArrayBuffer>>,
    admission: DetailAdmission,
    session?: MaskFitSession,
    retainDisplay?: boolean,
  ) => Promise<boolean | void>,
  borrow?: () => Promise<{ device: GPUDevice; adapter: string }>,
): Promise<MaskStackPreparationResult> {
  if (process.versions.electron)
    throw new Error('Texture preparation requires the isolated Node worker.')
  const job = structuredClone(input)
  signal.throwIfAborted()
  if (!hasMaskedTexture(job.adjustments)) return { skipped: true, textureJobs: 0 }
  validateExportAdmission(job.admission)
  const resolvedMasks = job.adjustments.localMasks ?? []
  validateMaskCoverageSize(resolvedMasks)
  const masks = resolvedMasks.filter((mask) => mask.enabled && hasMaskAdjustments(mask))
  const asset = job.parent.asset,
    count = asset.width * asset.height,
    metadataBytes = Buffer.byteLength(JSON.stringify(job.adjustments)) * 4,
    candidatePath = resolve(join(outputDirectory, 'mask-stack.f32')),
    unionPath = resolve(join(outputDirectory, 'mask-union.f32'))
  // On a warm parent the optional offer and native composition happen
  // inside this one worker call, with no second main-process admission.
  const overlap = {
    policy: job.admission.policy,
    reservation: {
      ramBytes: job.admission.reservation.ramBytes + FIT_REDISPLAY_RESERVE.ramBytes,
      vramBytes: job.admission.reservation.vramBytes + FIT_REDISPLAY_RESERVE.vramBytes,
    },
  }
  const retainDisplay = !!(
    preview &&
    job.interactiveFit &&
    !job.interactiveFit.primeOnly &&
    job.domain === 'scene-linear' &&
    textureFitsWithDisplay(asset, overlap)
  )
  const plannedAdmission = retainDisplay ? overlap : job.admission
  if ([candidatePath, unionPath].includes(resolve(asset.path)))
    throw new Error('Texture output must not overlap its immutable parent.')
  if (
    !textureGridFits(asset.width, asset.height, job.domain === 'scene-linear') ||
    asset.byteLength * 8 + count * 12 + metadataBytes + job.admission.reservation.ramBytes >
      job.admission.policy.ram.effectiveBytes
  )
    throw new Error(
      'Automatic resource policy refuses complete ordered Texture preparation; no reduced-resolution retry.',
    )
  const pointContext = preparedMaskStackContext(job)
  // A warm interactive request can publish before reading hundreds of MiB.
  // Native composition always authenticates this request's own parent. On a
  // miss the display sampler and native pass share that one verified read.
  let parent: Float32Array<ArrayBuffer> | undefined
  const timings: Record<string, number> = {}
  const readParent = async () => {
    signal.throwIfAborted()
    if (!parent) {
      const start = performance.now()
      const pixels = new Float32Array(count * 4)
      await validateWorkingAsset(asset, signal, new Uint8Array(pixels.buffer))
      timings.maskParentReadAndVerifyMs = performance.now() - start
      signal.throwIfAborted()
      parent = pixels
    }
    return parent
  }
  // Spend spare RAM on at most one expensive prefix, not every combination of
  // enabled masks. A new ordered input or working parent makes it ineligible.
  let firstTexture = masks.length - 1
  while (firstTexture >= 0 && !masks[firstTexture].texture) firstTexture--
  const cacheable =
    scratch &&
    !masks.some((root) =>
      maskCoverageNodes(root).some(
        (node) => node.base || node.range || node.preparedCoverage || node.preparedRangeBase,
      ),
    )
  const prefixBytes = count * 20
  const edgeBytes = 128 * 1024 ** 2
  const nativeBytes = asset.byteLength * 3 + count * 12 + metadataBytes
  const remaining =
    plannedAdmission.policy.ram.effectiveBytes - plannedAdmission.reservation.ramBytes
  // Edges run before point processing; neither stage may have to compete
  // with a speculative checkpoint. A small crop still owns a full-size
  // coverage decode, packet, upload and encoded coverage on the point path.
  const geometry = job.adjustments.maskGeometry ?? asset.maskGeometry
  const canonicalPixels =
    (geometry?.canonicalWidth ?? asset.width) * (geometry?.canonicalHeight ?? asset.height)
  const atlas = masks.some((root) =>
    maskCoverageNodes(root).some(
      (node) =>
        node.base ||
        node.range ||
        node.preparedCoverage ||
        node.edge.featherPx ||
        node.edge.shiftPx,
    ),
  )
  const pointBytes =
    asset.byteLength * 8 +
    count * 12 +
    1024 ** 2 +
    2 * maskCapabilities.maxRetainedBytes +
    metadataBytes +
    (atlas ? canonicalPixels * 4 + 4 * 1024 ** 2 + maskCapabilities.maxLiveBaseEncodedBytes * 4 : 0)
  const spare = scratch
    ? Math.min(
        remaining -
          nativeBytes -
          Math.max(pointBytes, edgeWorkingSet(asset, job.adjustments, plannedAdmission)),
        job.domain === 'raster'
          ? rasterProofSpare(asset, job.adjustments, job.admission)
          : Infinity,
      )
    : 0
  const keepEdges = cacheable && spare >= edgeBytes
  const keepPrefix =
    keepEdges &&
    (firstTexture > 0 || !!scratch?.prefix) &&
    prefixBytes <= 384 * 1024 ** 2 &&
    spare >= edgeBytes + prefixBytes
  // Fit's 32 MiB plane cap plus the same conservative allowance for an
  // independent 32 MiB encoded coverage cache as native edges above.
  const fitBytes = 32 * 1024 ** 2 + edgeBytes
  const prefixScratch = (keepEdges ? edgeBytes : 0) + (keepPrefix ? prefixBytes : 0)
  // The field enters before the first Texture's coverage, amount and point
  // edits. Include all earlier operations, the verified parent and geometry.
  // Prefer existing checkpoints and refuse speculative work under pressure.
  const fieldBytes = Math.ceil(asset.width / 2) * Math.ceil(asset.height / 2) * 8
  const earlier = masks.slice(firstTexture + 1)
  const fieldKey =
    scratch &&
    firstTexture >= 0 &&
    fieldBytes <= 32 * 1024 ** 2 &&
    spare >= prefixScratch + fieldBytes * 3 + (job.interactiveFit ? fitBytes : 0) &&
    !earlier.some((root) =>
      maskCoverageNodes(root).some(
        (node) => node.base || node.range || node.preparedCoverage || node.preparedRangeBase,
      ),
    )
      ? preparedMaskStackContext({
          ...job,
          adjustments: { ...job.adjustments, localMasks: earlier },
        })
      : undefined
  const nativeScratch = prefixScratch + (fieldKey ? fieldBytes * 3 : 0)
  const prefixKey = keepPrefix
    ? preparedMaskStackContext({
        ...job,
        adjustments: { ...job.adjustments, localMasks: masks.slice(firstTexture) },
      })
    : undefined
  if (scratch) {
    if (
      scratch.field &&
      (scratch.field.key !== fieldKey ||
        scratch.field.data.byteLength !== fieldBytes ||
        digest(scratch.field.data) !== scratch.field.sha256)
    )
      scratch.field = undefined
    if (!keepEdges || scratch.parent !== asset.sha256) scratch.edges = undefined
    if (!prefixKey || scratch.prefix?.key !== prefixKey) scratch.prefix = undefined
    if (
      job.domain !== 'scene-linear' ||
      scratch.parent !== asset.sha256 ||
      spare < nativeScratch + fitBytes
    )
      scratch.fit = undefined
    if (
      preview &&
      job.interactiveFit &&
      job.domain === 'scene-linear' &&
      spare >= nativeScratch + fitBytes
    )
      scratch.fit ??= { key: '', edges: new Map() }
    scratch.parent = asset.sha256
  }
  const saved = scratch?.prefix?.pixels
  const reserve = (ramBytes: number, base = job.admission): DetailAdmission => ({
    policy: job.admission.policy,
    reservation: {
      ramBytes: base.reservation.ramBytes + ramBytes,
      vramBytes: base.reservation.vramBytes,
    },
  })
  // Scratch is planned against the possible overlap, but only a successful
  // lease publication leaves a live display charge during composition.
  let displayRetained = false
  if (
    preview &&
    job.interactiveFit &&
    job.domain === 'scene-linear' &&
    (!job.interactiveFit.primeOnly || scratch?.fit)
  ) {
    try {
      displayRetained = !!(await preview(
        readParent,
        reserve(
          (scratch?.fit ? fitBytes : 0) +
            (keepEdges ? edgeBytes : 0) +
            (saved ? prefixBytes : 0) +
            (scratch?.field?.data.byteLength ?? 0),
        ),
        scratch?.fit,
        retainDisplay,
      ))
      if (displayRetained && !retainDisplay) throw new Error('Unadmitted Fit lease.')
    } finally {
      // Level zero, unsupported coverage and tight resource policies all
      // decline the optional pass. Never charge an empty session to native.
      if (scratch && !scratch.fit?.pixels) scratch.fit = undefined
    }
    signal.throwIfAborted()
  }
  const data = await readParent()
  if (scratch?.fit && retainedMaskBytes({ fit: scratch.fit }) > spare - nativeScratch)
    scratch.fit = undefined
  const admission = reserve(
    nativeBytes + nativeScratch + retainedMaskBytes({ fit: scratch?.fit }),
    displayRetained ? overlap : job.admission,
  )
  const pointJob: TexturePointJob = {
    width: asset.width,
    height: asset.height,
    domain: job.domain,
    data,
    adjustments: job.adjustments,
    maskParameters: { ...job.adjustments, localMasks: masks },
    transform: job.transform ?? asset.transform,
    whiteBalance: job.whiteBalance,
    admission,
    edgeCache: keepEdges && scratch ? (scratch.edges ??= new Map()) : undefined,
  }
  const point = await createOrderedPointGpu(await borrow?.())
  let candidateFile: Awaited<ReturnType<typeof open>> | undefined,
    unionFile: Awaited<ReturnType<typeof open>> | undefined,
    ownedCandidate = false,
    ownedUnion = false,
    complete = false
  try {
    candidateFile = await open(candidatePath, 'wx')
    ownedCandidate = true
    unionFile = await open(unionPath, 'wx')
    ownedUnion = true
    const composing = performance.now()
    const result = await point.compose(
      pointJob,
      signal,
      prefixKey ? { index: firstTexture, saved } : undefined,
      fieldKey && !saved ? { index: firstTexture, data: scratch?.field?.data } : undefined,
    )
    const { data: candidate, union, textureJobs } = result
    timings.maskOrderedCompositionMs = performance.now() - composing
    timings.maskEvaluatedAnchors = result.evaluatedAnchors
    timings.maskFieldMs = result.fieldMs
    timings.maskTextureJobs = textureJobs
    timings.maskRoots = masks.length
    const memory = {
      ramBytes: result.memory.ramBytes + admission.reservation.ramBytes,
      gpuBytes: result.memory.gpuBytes + admission.reservation.vramBytes,
    }
    if (!candidate || !union)
      return {
        skipped: true,
        textureJobs: 0,
        adapter: point.adapter,
        memory,
      }
    signal.throwIfAborted()
    const candidateBytes = Buffer.from(
        candidate.buffer,
        candidate.byteOffset,
        candidate.byteLength,
      ),
      unionBytes = Buffer.from(union.buffer, union.byteOffset, union.byteLength)
    const writing = performance.now()
    // Both planes are immutable and already admitted. Overlap the two
    // writes with their digests; drain both before cleanup or publication.
    const writePlane = async (
      file: NonNullable<typeof candidateFile>,
      bytes: Buffer,
      stride: number,
    ) => {
      const band = asset.width * 64 * stride
      for (let offset = 0; offset < bytes.length; offset += band)
        await writeHdrStrip(file, bytes.subarray(offset, offset + band), offset, signal)
    }
    const writes = Promise.allSettled([
      writePlane(candidateFile, candidateBytes, 16),
      writePlane(unionFile, unionBytes, 4),
    ])
    const candidateHash = digest(candidate),
      unionHash = digest(union)
    timings.maskPlaneHashMs = performance.now() - writing
    for (const result of await writes) if (result.status === 'rejected') throw result.reason
    await candidateFile.close()
    candidateFile = undefined
    await unionFile.close()
    unionFile = undefined
    timings.maskPlaneWriteMs = performance.now() - writing
    signal.throwIfAborted()
    const unkeyed: Omit<PreparedMaskStack, 'key'> = {
      policy: PREPARED_MASK_STACK_POLICY,
      state: 'complete',
      consumed: PREPARED_MASK_STACK_CONSUMED,
      gridPolicy: PREPARED_MASK_STACK_GRID_POLICY,
      domain: job.domain,
      parent: job.parent,
      context: pointContext,
      textureIdentity: createHash('sha256')
        .update(maskedTextureKey(job.adjustments)!)
        .digest('hex'),
      candidate: {
        path: candidatePath,
        width: asset.width,
        height: asset.height,
        byteLength: candidate.byteLength,
        sha256: candidateHash,
      },
      union: { path: unionPath, byteLength: union.byteLength, sha256: unionHash },
    }
    const stack: PreparedMaskStack = { ...unkeyed, key: preparedMaskStackKey(unkeyed) }
    validatePreparedMaskStack(stack, job)
    if (scratch && prefixKey && result.saved)
      scratch.prefix = { key: prefixKey, pixels: result.saved }
    const reusedField = !!result.reconstructed && result.reconstructed === scratch?.field?.data
    if (scratch && fieldKey && result.reconstructed && !reusedField)
      scratch.field = {
        key: fieldKey,
        data: result.reconstructed,
        sha256: digest(result.reconstructed),
      }
    complete = true
    return {
      request: { stack, admission: job.admission },
      skipped: false,
      adapter: point.adapter,
      textureJobs,
      reusedPrefix: !!saved,
      reusedField,
      timings: { ...timings, maskPrefixHit: Number(!!saved), maskFieldHit: Number(reusedField) },
      memory,
    }
  } finally {
    try {
      await point.close()
    } finally {
      try {
        await candidateFile?.close()
      } finally {
        try {
          await unionFile?.close()
        } finally {
          if (ownedCandidate && !complete) await rm(candidatePath, { force: true })
          if (ownedUnion && !complete) await rm(unionPath, { force: true })
        }
      }
    }
  }
}

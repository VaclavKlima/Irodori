import { createHash } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import type { ProcessingOptions } from '../shared/lens'
import {
  HDR_HEIC_SOURCE_VERSION,
  HDR_JPEG_SOURCE_VERSION,
  HDR_RAW_SOURCE_VERSION,
  HDR_SOURCE_VERSION,
  validateHdrSource,
} from '../shared/hdr'
import { frameByteLength } from '../shared/preview-frame'
import { retouchPixelIdentity } from '../shared/retouch-render'
import { CROP_POLICY, LENS_RENDER_VERSION } from './processing/lens-correction'
import { HEIC_RENDER_VERSION, rawDecoderDefinitions } from './processing/formats'
import { cameraProfiles } from './processing/cameras'
import {
  CROP_GEOMETRY_VERSION,
  cropGeometry,
  type CropGeometry,
  type CropSettings,
} from '../shared/crop'
import { CROP_FILTER_VERSION } from '../shared/crop-filter'
import { validateDetailTransform } from './processing/detail-identity'

export type WorkingAsset = NonNullable<ProcessingOptions['workingAsset']>
/** Positive evidence of damaged cache contents, never an I/O or device failure. */
export class WorkingAssetIntegrityError extends Error {
  constructor(
    message: string,
    readonly missing = false,
  ) {
    super(message)
  }
}
export type WorkingAssetRendition = 'working' | 'primary'
export interface WorkingGridSource {
  width: number
  height: number
  maskGeometry?: import('../shared/mask-geometry').MaskGeometry
}
export interface WorkingAssetLease {
  /** Optional, separately pinned native point result. Never replaces the linear asset. */
  preparedMaskStack?: import('./processing/prepared-mask-stack').PreparedMaskStack
  /** Native pre-crop geometry of an already prepared working grid. */
  gridSource?: WorkingGridSource
  identity: string
  asset: WorkingAsset
  backend?: 'cpu' | 'gpu'
  fallback?: string
  detailSource?: import('./processing/detail-identity').DetailSourceLineage
  release: () => void
}

/** Pixel identity excludes authoring constraints that leave the compiled sampling map unchanged. */
export function croppedWorkingIdentity(base: string, geometry: CropGeometry): string {
  if (geometry.identity) return base
  return createHash('sha256')
    .update(
      JSON.stringify([
        base,
        CROP_GEOMETRY_VERSION,
        geometry.pixelAligned ? 'native-copy-v1' : CROP_FILTER_VERSION,
        geometry.source.width,
        geometry.source.height,
        geometry.width,
        geometry.height,
        geometry.outputToSource,
      ]),
    )
    .digest('hex')
}

export function currentWorkingIdentity(
  base: string,
  source: CropGeometry['source'],
  settings?: CropSettings,
): string {
  return settings ? croppedWorkingIdentity(base, cropGeometry(source, settings)) : base
}

/** Keep HEIC decoder changes local to its working assets and display frames. */
export function rasterSourceVersion(metadata: ProcessingOptions['metadata'], workingOnly: boolean) {
  if (metadata.heic)
    return workingOnly && metadata.heic.gainMap?.state === 'supported'
      ? HDR_HEIC_SOURCE_VERSION
      : HEIC_RENDER_VERSION
  if (metadata.hdrJpeg) return workingOnly ? HDR_JPEG_SOURCE_VERSION : 'jpeg-sdr-primary-v1'
  return null
}

/** Source/corrections own this uncropped identity; point edits and geometry are frozen separately. */
export function workingSourceIdentity(
  id: string,
  options: ProcessingOptions,
  workingOnly = true,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        options.sourceSha256 ?? id,
        'canonical-mask-geometry-v1',
        rasterSourceVersion(options.metadata, workingOnly),
        options.processing ?? 'display-referred-v1',
        options.processing === 'hdr-v1'
          ? options.metadata.mergeMaster
            ? HDR_SOURCE_VERSION
            : HDR_RAW_SOURCE_VERSION
          : null,
        LENS_RENDER_VERSION,
        CROP_POLICY,
        rawDecoderDefinitions,
        cameraProfiles,
        options.metadata.lensProfile.identity,
        options.metadata.whiteBalance?.identity,
        options.settings,
        ...retouchPixelIdentity(options.retouch),
        ...(options.depthBlur ? [options.depthBlur.edit] : []),
      ]),
    )
    .digest('hex')
}

/** Validate metadata, strips and the whole digest. A consumer that already
 * budgets a full buffer can take those same verified bytes, avoiding a second
 * read/hash and a window for the file to change between reads. */
export async function validateWorkingAsset(
  asset: WorkingAsset,
  signal: AbortSignal,
  destination?: Uint8Array,
): Promise<void> {
  signal.throwIfAborted()
  if (destination && destination.byteLength !== asset.byteLength)
    throw new Error('Invalid working asset destination.')
  const hdr = asset.hdr
  if (!hdr) {
    if (
      asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
      asset.byteLength > 512 * 1024 ** 2 ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)
    )
      throw new Error('Invalid raster working asset.')
    validateDetailTransform(asset.transform)
  } else {
    validateHdrSource(hdr.source)
    if (
      hdr.kind !== 'hdr-working-v1' ||
      hdr.source.processing !== 'hdr-v1' ||
      asset.width !== hdr.width ||
      asset.height !== hdr.height ||
      asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
      asset.byteLength !== hdr.byteLength ||
      asset.byteLength > 512 * 1024 ** 2 ||
      !/^[a-f0-9]{64}$/.test(asset.sha256) ||
      asset.sha256 !== hdr.sha256 ||
      !Array.isArray(hdr.strips) ||
      hdr.strips.length !== Math.ceil(asset.height / 64) ||
      hdr.strips.some(
        (strip, index) =>
          strip.byteLength !== Math.min(64, asset.height - index * 64) * asset.width * 16 ||
          !/^[a-f0-9]{64}$/.test(strip.sha256),
      )
    )
      throw new Error('Invalid HDR working asset.')
  }
  // Only disappearance of this indexed file is a cache miss. An ENOENT
  // from a decoder, GPU helper or the original must remain an I/O failure.
  const unavailable = (error: unknown): never => {
    signal.throwIfAborted()
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new WorkingAssetIntegrityError('Missing generated working asset.', true)
    throw error
  }
  const info = await lstat(asset.path).catch(unavailable)
  signal.throwIfAborted()
  if (!info.isFile() || info.isSymbolicLink() || info.size !== asset.byteLength)
    throw new WorkingAssetIntegrityError('Incomplete HDR working asset.')
  const file = await open(asset.path, 'r').catch(unavailable)
  try {
    const opened = await file.stat()
    if (opened.dev !== info.dev || opened.ino !== info.ino || opened.size !== asset.byteLength)
      throw new WorkingAssetIntegrityError('HDR working asset changed during validation.')
    signal.throwIfAborted()
    const digest = createHash('sha256')
    if (hdr && destination) {
      // The admitted native frame is already the read buffer. Hash its actual
      // strips in place, without a second 300 MiB stream of temporary chunks.
      const read = async (position: number, end: number) => {
        while (position < end) {
          signal.throwIfAborted()
          const { bytesRead } = await file.read(destination, position, end - position, position)
          signal.throwIfAborted()
          if (!bytesRead) throw new WorkingAssetIntegrityError('Incomplete HDR working strip.')
          position += bytesRead
        }
      }
      // The next band owns a disjoint range of the already admitted
      // destination. Overlap one file read with both hashes of this band,
      // draining the read even if verification fails or the job is cancelled.
      let position = 0
      const readBand = (start: number) =>
        read(start, Math.min(start + 64 * asset.width * 16, asset.byteLength))
      await readBand(0)
      for (const strip of hdr.strips) {
        const end = position + strip.byteLength
        const bytes = destination.subarray(position, end)
        const pending = end < asset.byteLength ? readBand(end) : undefined
        try {
          if (createHash('sha256').update(bytes).digest('hex') !== strip.sha256)
            throw new WorkingAssetIntegrityError('Damaged HDR working strip.')
          digest.update(bytes)
        } finally {
          await pending
        }
        position = end
      }
      if (position !== asset.byteLength || digest.digest('hex') !== asset.sha256)
        throw new WorkingAssetIntegrityError('Damaged HDR working asset.')
      // POSIX permits reads to finish after unlink. Never leave a vanished
      // file indexed just because this descriptor could still read it.
      const current = await lstat(asset.path).catch(unavailable)
      signal.throwIfAborted()
      if (current.dev !== opened.dev || current.ino !== opened.ino)
        throw new WorkingAssetIntegrityError('HDR working asset replaced during validation.')
      return
    }
    let stripDigest = createHash('sha256'),
      stripIndex = 0,
      stripBytes = 0
    let position = 0
    for await (const chunk of file.createReadStream({
      autoClose: false,
      signal,
      ...(destination && { highWaterMark: 1024 ** 2 }),
    })) {
      digest.update(chunk)
      destination?.set(chunk, position)
      position += chunk.byteLength
      let offset = 0
      while (hdr && offset < chunk.length) {
        const strip = hdr.strips[stripIndex]
        if (!strip) throw new Error('Unexpected HDR working bytes.')
        const count = Math.min(chunk.length - offset, strip.byteLength - stripBytes)
        stripDigest.update(chunk.subarray(offset, offset + count))
        offset += count
        stripBytes += count
        if (stripBytes === strip.byteLength) {
          if (stripDigest.digest('hex') !== strip.sha256)
            throw new Error('Damaged HDR working strip.')
          stripDigest = createHash('sha256')
          stripIndex++
          stripBytes = 0
        }
      }
    }
    signal.throwIfAborted()
    if (
      position !== asset.byteLength ||
      digest.digest('hex') !== asset.sha256 ||
      (hdr && stripIndex !== hdr.strips.length) ||
      stripBytes !== 0
    )
      throw new Error(`Damaged ${hdr ? 'HDR' : 'raster'} working asset.`)
  } finally {
    await file.close()
  }
}

/** A prepared crop stays on disk; no second full raster frame is retained for consumption. */
export async function* readWorkingStrips(asset: WorkingAsset, signal: AbortSignal) {
  await validateWorkingAsset(asset, signal)
  const file = await open(asset.path, 'r'),
    hash = createHash('sha256')
  try {
    for (let y = 0; y < asset.height; y += 64) {
      const bytes = Buffer.alloc(asset.width * Math.min(64, asset.height - y) * 16)
      let offset = 0
      while (offset < bytes.byteLength) {
        signal.throwIfAborted()
        const read = await file.read(
          bytes,
          offset,
          bytes.byteLength - offset,
          y * asset.width * 16 + offset,
        )
        if (!read.bytesRead) throw new Error('Incomplete working image strip.')
        offset += read.bytesRead
      }
      hash.update(bytes)
      yield new Float32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength / 4)
    }
    if (hash.digest('hex') !== asset.sha256)
      throw new Error('Working image changed during consumption.')
  } finally {
    await file.close()
  }
}

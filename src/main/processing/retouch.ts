import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import sharp, { type Metadata } from 'sharp'
import type { DetailAdmission } from '../../shared/detail-resources'
import { validateExportAdmission } from '../../shared/export-resources'
import { validateTextureRecipe } from '../../shared/retouch-texture'
import { retouchLimits } from '../../shared/retouch'
import {
  validateHdrRetouchMapping,
  validateRetouchColorMatch,
  validateRetouchProviderSide,
  type RetouchRenderRepair,
  type RetouchSourceDomain,
} from '../../shared/retouch-render'
import { maskOutputSize, validateMaskGeometry, type MaskGeometry } from '../../shared/mask-geometry'
import {
  createRetouchGpu,
  retouchColorCalibrationBytes,
  retouchCompositeRegion,
  RETOUCH_BAND_ROWS,
  RETOUCH_PARAMETER_BYTES,
} from '../gpu/retouch'

export function validateRetouchRaster(metadata: Metadata) {
  if (!['jpeg', 'png'].includes(metadata.format ?? '') || (metadata.pages ?? 1) !== 1)
    throw new Error('Retouch requires an opaque SDR JPEG or PNG.')
}

export function validateRetouchOpacity(values: Float32Array<ArrayBufferLike>) {
  for (let i = 3; i < values.length; i += 4)
    if (values[i] !== 1) throw new Error('Retouch requires a fully opaque photo.')
}

async function readRepairAsset(
  value: RetouchRenderRepair['patch'],
  maximumBytes: number,
  signal: AbortSignal,
  exact = false,
) {
  signal.throwIfAborted()
  if (!/^[0-9a-f]{64}$/.test(value.sha256)) throw new Error('Invalid Retouch asset hash.')
  const file = await open(value.path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      info.size < 1 ||
      info.size > maximumBytes ||
      (exact && info.size !== maximumBytes)
    )
      throw new Error('Invalid Retouch asset size.')
    const bytes = Buffer.alloc(Math.ceil(info.size / 4) * 4)
    let offset = 0
    while (offset < info.size) {
      signal.throwIfAborted()
      const { bytesRead } = await file.read(bytes, offset, info.size - offset, offset)
      if (!bytesRead) throw new Error('The Retouch asset is incomplete.')
      offset += bytesRead
    }
    const content = bytes.subarray(0, info.size)
    if (
      (await file.stat()).size !== info.size ||
      createHash('sha256').update(content).digest('hex') !== value.sha256
    )
      throw new Error('The Retouch asset no longer matches the saved pixels.')
    return { content, padded: bytes }
  } finally {
    await file.close()
  }
}

/** Consume each immutable patch in creation order, before any crop, detail or color processing. */
export async function composeRetouch(
  frame: {
    width: number
    height: number
    data: Float32Array<ArrayBufferLike>
    maskGeometry?: MaskGeometry
  },
  repairs: readonly RetouchRenderRepair[],
  admission: DetailAdmission | undefined,
  signal: AbortSignal,
  domain: RetouchSourceDomain = 'linear-srgb',
): Promise<void> {
  if (!repairs.length) return
  if (!admission) throw new Error('Retouch requires current managed image admission.')
  validateExportAdmission(admission)
  const { width, height, data, maskGeometry } = frame
  if (data.length !== width * height * 4) throw new Error('Invalid Retouch source pixels.')
  if (maskGeometry) {
    validateMaskGeometry(maskGeometry)
    const output = maskOutputSize(maskGeometry)
    if (maskGeometry.crop || output.width !== width || output.height !== height)
      throw new Error('Retouch requires the uncropped source geometry.')
  }
  const canonicalWidth = maskGeometry?.canonicalWidth ?? width,
    canonicalHeight = maskGeometry?.canonicalHeight ?? height,
    patchLimit = retouchLimits.candidateSide ** 2 * 4,
    distortionBytes = (maskGeometry?.correction?.distortion.length ?? 1) * 4
  const jobs = repairs.map((repair) => {
    const { x, y, size } = repair.bounds
    if (domain === 'scene-linear-rec2020') validateHdrRetouchMapping(repair.hdr)
    else if (repair.hdr) throw new Error('HDR Retouch pixels require the scene-linear source.')
    if (repair.colorMatch !== undefined) validateRetouchColorMatch(repair.colorMatch, repair.hdr)
    if (
      ![x, y, size].every(Number.isSafeInteger) ||
      x < 0 ||
      y < 0 ||
      size < 1 ||
      size > retouchLimits.nativeContextSide ||
      x + size > canonicalWidth ||
      y + size > canonicalHeight
    )
      throw new Error('Retouch placement is outside the current source geometry.')
    if (repair.texture) {
      if (domain !== 'linear-srgb') throw new Error('Texture refinement requires an SDR repair.')
      validateTextureRecipe(repair.texture.recipe, canonicalWidth, canonicalHeight, repair.bounds)
    }
    const textureBytes = repair.texture
      ? repair.texture.recipe.donor[2] * repair.texture.recipe.donor[3] * 4
      : 0
    const minimumCandidateSide = validateRetouchProviderSide(size, repair.providerSide),
      region = retouchCompositeRegion(repair.bounds, width, height, maskGeometry),
      bandBytes = region.width * Math.min(region.height, RETOUCH_BAND_ROWS) * 16,
      coverageBytes = Math.ceil((size * size) / 4) * 4,
      calibrationBytes = distortionBytes + retouchColorCalibrationBytes(repair.colorMatch)
    if (
      admission.reservation.ramBytes +
        textureBytes * 2 +
        data.buffer.byteLength +
        retouchLimits.candidateBytes +
        4 * patchLimit +
        2 * coverageBytes +
        4 * bandBytes +
        calibrationBytes >
        admission.policy.ram.effectiveBytes ||
      admission.reservation.vramBytes +
        textureBytes +
        patchLimit +
        coverageBytes +
        2 * bandBytes +
        calibrationBytes +
        RETOUCH_PARAMETER_BYTES >
        admission.policy.vram.effectiveBytes
    )
      throw new Error('Retouch exceeds the managed image memory budget.')
    return { repair, region, minimumCandidateSide, textureBytes }
  })
  signal.throwIfAborted()
  const gpu = await createRetouchGpu()
  try {
    for (const { repair, region, minimumCandidateSide, textureBytes } of jobs) {
      const { size } = repair.bounds,
        { content } = await readRepairAsset(repair.patch, retouchLimits.candidateBytes, signal),
        { padded } = await readRepairAsset(repair.coverage, size * size, signal, true),
        decoder = sharp(content, { limitInputPixels: retouchLimits.candidateSide ** 2 }),
        png = await decoder.metadata(),
        edge = png.width
      if (
        png.format !== 'png' ||
        edge !== png.height ||
        edge < minimumCandidateSide ||
        edge > retouchLimits.candidateSide ||
        (png.pages ?? 1) !== 1
      )
        throw new Error('The Retouch patch must be a single matching opaque PNG square.')
      const decoded = await decoder
        .toColourspace('srgb')
        .ensureAlpha()
        .raw({ depth: 'uchar' })
        .toBuffer()
      if (
        decoded.byteLength !== edge * edge * 4 ||
        new Uint32Array(decoded.buffer, decoded.byteOffset, decoded.byteLength / 4).some(
          (pixel) => pixel >>> 24 !== 255,
        )
      )
        throw new Error('The Retouch patch contains invalid or transparent pixels.')
      signal.throwIfAborted()
      await gpu.composite(
        data,
        width,
        repair.bounds,
        region,
        decoded,
        edge,
        padded,
        signal,
        repair.hdr,
        repair.colorMatch,
        repair.texture
          ? {
              recipe: repair.texture.recipe,
              pixels: (await readRepairAsset(repair.texture, textureBytes, signal, true)).content,
            }
          : undefined,
      )
    }
  } finally {
    gpu.close()
  }
  signal.throwIfAborted()
}

import { createHash } from 'node:crypto'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { CropSettings } from '../../shared/crop'
import { cropGeometry } from '../../shared/crop'
import type { DetailAdmission } from '../../shared/detail-resources'
import { exportResizeGpuAllocation, requireExportAllocation } from '../../shared/export-resources'
import type { ProcessingOptions } from '../../shared/lens'
import { croppedMaskGeometry, identityMaskGeometry } from '../../shared/mask-geometry'
import { neutralDetailSharpening, neutralNoiseReduction } from '../../shared/spatial-detail'
import { workingGeometry } from '../../shared/upscaling'
import { resizeLinearGpu } from '../export/resize'
import { readWorkingStrips, validateWorkingAsset, type WorkingAsset } from '../working-assets'
import { cropWorkingSource } from './cropped-asset'
import { detailBands, type DetailBandDiagnostics } from './detail-bands'
import { resolveDetailSettings } from './detail-identity'
import { writeHdrStrip } from './write-hdr-strip'

/** One hash per 64 rows, shared by raster and independent HDR/primary preparations. */
async function writeAsset(
  path: string,
  parent: WorkingAsset,
  width: number,
  height: number,
  signal: AbortSignal,
  produce: (write: (pixels: Float32Array) => Promise<void>) => Promise<void>,
) {
  const file = await open(path, 'wx'),
    digest = createHash('sha256')
  const strips: { byteLength: number; sha256: string }[] = []
  let offset = 0,
    stripBytes = 0,
    stripHash = createHash('sha256'),
    complete = false
  try {
    await produce(async (pixels) => {
      signal.throwIfAborted()
      const bytes = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)
      if (offset + bytes.length > width * height * 16)
        throw new Error('Invalid working image length.')
      await writeHdrStrip(file, bytes, offset, signal)
      digest.update(bytes)
      let cursor = 0
      while (cursor < bytes.length) {
        const length = Math.min(64 * width * 16 - stripBytes, bytes.length - cursor)
        stripHash.update(bytes.subarray(cursor, cursor + length))
        stripBytes += length
        cursor += length
        if (stripBytes === 64 * width * 16 || offset + cursor === width * height * 16) {
          strips.push({ byteLength: stripBytes, sha256: stripHash.digest('hex') })
          stripHash = createHash('sha256')
          stripBytes = 0
        }
      }
      offset += bytes.length
    })
    signal.throwIfAborted()
    if (offset !== width * height * 16) throw new Error('Incomplete working image.')
    const descriptor = {
      width,
      height,
      byteLength: offset,
      sha256: digest.digest('hex'),
      maskGeometry: parent.maskGeometry,
    }
    const hdr = parent.hdr ? { ...parent.hdr, ...descriptor, strips } : undefined
    if (hdr) delete hdr.url
    complete = true
    return { ...descriptor, path, transform: parent.transform, ...(hdr ? { hdr } : {}) }
  } finally {
    await file.close()
    if (!complete) await rm(path, { force: true })
  }
}

async function filterAsset(
  path: string,
  asset: WorkingAsset,
  controls: ReturnType<typeof resolveDetailSettings>,
  admission: DetailAdmission,
  signal: AbortSignal,
) {
  const diagnostics: DetailBandDiagnostics = {
    backend: 'gpu',
    cpuTiles: 0,
    gpuTiles: 0,
    precisionRecoveryTiles: 0,
    maxSourceStrips: 0,
  }
  return writeAsset(path, asset, asset.width, asset.height, signal, async (write) => {
    for await (const band of detailBands(
      { width: asset.width, height: asset.height },
      { kind: 'strips', values: readWorkingStrips(asset, signal) },
      { ...admission, ...controls, backend: 'gpu', primaries: asset.hdr ? 'rec2020' : 'srgb' },
      signal,
      diagnostics,
    ))
      await write(band)
  })
}

/** Only the finished straight-alpha working image escapes the disposable preparation directory. */
export async function prepareUpscaledAsset(
  output: string,
  native: WorkingAsset,
  settings: CropSettings,
  options: ProcessingOptions,
  admission: DetailAdmission,
  signal: AbortSignal,
) {
  const crop = cropGeometry(native, settings),
    grid = workingGeometry(crop, options.upscaling),
    noise = resolveDetailSettings({
      noiseReduction: options.noiseReduction,
      detailSharpening: neutralDetailSharpening,
    }),
    sharp = resolveDetailSettings({
      detailSharpening: options.detailSharpening,
      noiseReduction: neutralNoiseReduction,
    })
  requireExportAllocation(
    exportResizeGpuAllocation(crop.width, crop.height, grid.width, grid.height, 4, admission),
    'Upscaling',
  )
  await validateWorkingAsset(native, signal)
  const tmp = await mkdtemp(join(dirname(output), 'working-grid-'))
  try {
    const denoised = noise.active
      ? await filterAsset(join(tmp, 'noise.f32'), native, noise, admission, signal)
      : native
    const { working: cropped } = await cropWorkingSource(
      denoised,
      settings,
      join(tmp, 'crop.f32'),
      admission,
      'gpu',
      signal,
    )
    const geometry = croppedMaskGeometry(
      native.maskGeometry ??
        native.hdr?.maskGeometry ??
        identityMaskGeometry(native.width, native.height),
      grid,
    )
    let adapter: string | undefined
    const enlarged = await writeAsset(
      sharp.active ? join(tmp, 'resized.f32') : output,
      { ...cropped, maskGeometry: geometry },
      grid.width,
      grid.height,
      signal,
      async (write) => {
        if (grid.width === crop.width && grid.height === crop.height) {
          for await (const strip of readWorkingStrips(cropped, signal)) await write(strip)
          return
        }
        const result = await resizeLinearGpu(
          cropped.path,
          crop.width,
          crop.height,
          grid.width,
          grid.height,
          4,
          write,
          admission,
          signal,
        )
        adapter = result.adapter
      },
    )
    const working = sharp.active
      ? await filterAsset(output, enlarged, sharp, admission, signal)
      : enlarged
    return { working, backend: 'gpu' as const, adapter, fallback: undefined }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

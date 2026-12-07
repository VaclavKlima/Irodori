import { createHash } from 'node:crypto'
import { open, readFile, stat } from 'node:fs/promises'
import { cropGeometry, type CropSettings } from '../../shared/crop'
import { cropFrameMemoryPlan, type CropAdmission } from '../../shared/crop-resources'
import { frameByteLength } from '../../shared/preview-frame'
import type { WorkingAsset } from '../working-assets'
import { prepareCropWorkingAsset } from './crop-preparation'
import { cropFrameReader } from './crop-frame'
import type { CropBackend } from './crop-bands'
import { writeHdrStrip } from './write-hdr-strip'
import { croppedMaskGeometry, identityMaskGeometry } from '../../shared/mask-geometry'

export async function cropWorkingSource(
  asset: WorkingAsset,
  settings: CropSettings,
  outputPath: string,
  admission: CropAdmission,
  requestedBackend: CropBackend,
  signal: AbortSignal,
) {
  const geometry = cropGeometry(asset, settings)
  if (geometry.identity)
    return { working: asset, backend: 'cpu' as const, adapter: undefined, fallback: undefined }
  let working: WorkingAsset
  let backend: 'cpu' | 'gpu', fallback: string | undefined, adapter: string | undefined
  if (asset.hdr) {
    const result = await prepareCropWorkingAsset(
      asset.path,
      {
        ...admission,
        asset: asset.hdr,
        settings: settings,
        backend: requestedBackend,
      },
      outputPath,
      signal,
    )
    working = {
      path: result.path,
      maskGeometry: result.asset.maskGeometry,
      width: result.asset.width,
      height: result.asset.height,
      byteLength: result.asset.byteLength,
      sha256: result.asset.sha256,
      transform: asset.transform,
      hdr: result.asset,
    }
    backend = result.backend === 'gpu' || result.backend === 'mixed' ? 'gpu' : 'cpu'
    fallback = result.fallback
    adapter = result.adapter
  } else {
    const memory = cropFrameMemoryPlan(geometry, admission)
    if (!memory.cpuAccepted)
      throw new Error('Crop preparation exceeds the frozen managed image budgets.')
    if (
      asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
      asset.byteLength > 512 * 1024 ** 2 ||
      (await stat(asset.path)).size !== asset.byteLength
    )
      throw new Error('Invalid crop working source.')
    const bytes = await readFile(asset.path)
    signal.throwIfAborted()
    if (
      bytes.byteLength !== asset.byteLength ||
      createHash('sha256').update(bytes).digest('hex') !== asset.sha256
    )
      throw new Error('Damaged crop working source.')
    const frame = {
        data: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
        width: asset.width,
        height: asset.height,
        transform: asset.transform,
      },
      prepared = cropFrameReader(
        frame,
        {
          settings: settings,
          admission,
          backend: requestedBackend,
        },
        signal,
      ),
      file = await open(outputPath, 'wx'),
      digest = createHash('sha256')
    try {
      let top = 0
      for await (const strip of prepared.strips) {
        const pixels = new Uint8Array(strip.buffer, strip.byteOffset, strip.byteLength)
        await writeHdrStrip(file, pixels, top * geometry.width * 16, signal)
        digest.update(pixels)
        top += strip.length / (geometry.width * 4)
      }
      if (top !== geometry.height) throw new Error('Incomplete cropped preview source.')
    } finally {
      await file.close()
      await prepared.strips.return(undefined)
    }
    working = {
      path: outputPath,
      maskGeometry: croppedMaskGeometry(
        asset.maskGeometry ?? identityMaskGeometry(asset.width, asset.height),
        geometry,
      ),
      width: geometry.width,
      height: geometry.height,
      byteLength: geometry.width * geometry.height * 16,
      sha256: digest.digest('hex'),
      transform: asset.transform,
    }
    backend =
      prepared.diagnostics.backend === 'gpu' || prepared.diagnostics.backend === 'mixed'
        ? 'gpu'
        : 'cpu'
    fallback = prepared.diagnostics.fallback
    adapter = prepared.diagnostics.adapter
  }
  return { working, backend, fallback, adapter }
}

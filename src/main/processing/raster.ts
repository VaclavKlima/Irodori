import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import sharp, { type Sharp } from 'sharp'
import {
  exportInputMemoryPlan,
  requireExportAllocation,
  type ExportAdmission,
} from '../../shared/export-resources'
import type { ProcessingMetadata } from '../../shared/lens'
import { HEIC_INPUT_LIMIT, isHeicFilename } from '../../shared/photo-formats'
import { MAX_FRAME_BYTES } from '../../shared/preview-frame'
import { openHeic } from './heic-codec'

async function heicBytes(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || !info.size) throw new Error('Expected a non-empty HEIC file.')
    const { size } = info
    if (size > HEIC_INPUT_LIMIT) throw new Error('HEIC exceeds the 128 MiB input limit.')
    const data = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await file.read(data, offset, size - offset, offset)
      if (!bytesRead) throw new Error('The HEIC file is incomplete.')
      offset += bytesRead
    }
    return data
  } finally {
    await file.close()
  }
}

export async function heicSource(path: string) {
  return openHeic(await heicBytes(path), true)
}

export async function inspectHeic(path: string) {
  return isHeicFilename(path) ? (await heicSource(path)).heic : undefined
}

/** Worker-only. Only browsing may decode a smaller primary. */
export async function rasterInput(
  path: string,
  target: 'full' | 'export' | 'thumbnail' | 'browse',
  admission?: ExportAdmission,
): Promise<{ input: Sharp; heic?: ProcessingMetadata['heic'] }> {
  if (!isHeicFilename(path))
    return {
      input: sharp(path, target === 'export' ? { limitInputPixels: MAX_FRAME_BYTES / 16 } : {}),
    }

  const data = await heicBytes(path)
  const { primary, heic } = await openHeic(data, target === 'browse' || target === 'thumbnail')
  if (admission)
    requireExportAllocation(exportInputMemoryPlan(heic.width, heic.height, admission, data.length))

  // The bundled sharp build has no HEVC codec. The system adapter returns oriented sRGB
  // pixels; giving sharp raw RGBA prevents a second EXIF rotation or ICC conversion.
  const decoded = await primary(target === 'thumbnail' ? 480 : target === 'browse' ? 2560 : 0)
  const { width, height } = decoded
  return { input: sharp(decoded.data, { raw: { width, height, channels: 4 } }), heic }
}

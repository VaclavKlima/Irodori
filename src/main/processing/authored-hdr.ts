import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { neutralAdjustments, srgbTransform } from '../../shared/adjustments'
import {
  HDR_HEIC_SOURCE_VERSION,
  validateHdrSource,
  type HdrWorkingAsset,
  type HdrSource,
} from '../../shared/hdr'
import type { ProcessingOptions } from '../../shared/lens'
import { HEIC_CODEC_VERSION } from '../../shared/photo-formats'
import { frameByteLength, MAX_FRAME_BYTES } from '../../shared/preview-frame'
import { depthHdrFile } from '../depth-blur/hdr'
import type { FullPreviewResult } from '../preview-types'
import { heicSource } from './raster'

export async function renderHdrHeic(path: string, output: string, options: ProcessingOptions) {
  const { heic, hdr } = await heicSource(path)
  const { width, height, gainMap } = heic
  const expected = options.metadata.heic
  if (gainMap?.state !== 'supported')
    throw new Error(gainMap?.reason ?? 'A supported HEIC gain map is required.')
  if (
    expected &&
    (expected.gainMap?.state !== 'supported' ||
      gainMap.encoding !== expected.gainMap.encoding ||
      gainMap.headroom !== expected.gainMap.headroom ||
      width !== expected.width ||
      height !== expected.height)
  )
    throw new Error('The HEIC gain map changed. Reopen the original.')
  const pixels = await hdr()
  return writeAuthoredHdr(
    output,
    options,
    width,
    height,
    {
      version: HDR_HEIC_SOURCE_VERSION,
      decoder: HEIC_CODEC_VERSION,
      display: { encoding: gainMap.encoding, headroom: gainMap.headroom, referenceWhiteNits: 203 },
    },
    (top, rows) => pixels.subarray(top * width * 16, (top + rows) * width * 16),
  )
}

/** Both containers supply already-oriented linear Rec.2020, relative to SDR white. */
export async function writeAuthoredHdr(
  output: string,
  options: ProcessingOptions,
  width: number,
  height: number,
  provenance: Pick<Extract<HdrSource, { display: object }>, 'decoder' | 'display' | 'version'>,
  readStrip: (top: number, rows: number) => Buffer,
): Promise<FullPreviewResult> {
  const byteLength = frameByteLength(width, height) * 4
  if (byteLength > MAX_FRAME_BYTES) throw new Error('HDR image exceeds the working memory limit.')
  const digest = createHash('sha256')
  const strips: HdrWorkingAsset['strips'] = []
  const path = join(output, 'linear.f32')
  const file = await open(path, 'wx')
  try {
    for (let top = 0; top < height; top += 64) {
      const rows = Math.min(64, height - top)
      const strip = readStrip(top, rows)
      if (strip.byteLength !== width * rows * 16) throw new Error('Incomplete HDR strip.')
      digest.update(strip)
      strips.push({
        byteLength: strip.byteLength,
        sha256: createHash('sha256').update(strip).digest('hex'),
      })
      await file.writeFile(strip)
    }
  } finally {
    await file.close()
  }
  let asset: HdrWorkingAsset = {
    kind: 'hdr-working-v1',
    width,
    height,
    byteLength,
    sha256: digest.digest('hex'),
    strips,
    source: {
      ...provenance,
      processing: 'hdr-v1',
      colorSpace: 'rec2020',
      whitePoint: 'D65',
      transfer: 'linear',
      alpha: 'straight',
      orientation: 'applied-once',
      normalization: { referenceWhite: 1, sourceSaturation: null },
    },
  }
  if (options.depthBlur) asset = await depthHdrFile(path, path, asset, options)
  validateHdrSource(asset.source)
  return {
    width,
    height,
    byteLength: 0,
    format: 'hdr-working',
    sha256: asset.sha256,
    placeholderBytes: 0,
    linear: { byteLength, sha256: asset.sha256, transform: srgbTransform, hdr: asset },
    adjustments: options.adjustments ?? neutralAdjustments,
    settingsRevision: options.revision,
    renderId: `${provenance.version}-${asset.sha256}`,
  }
}

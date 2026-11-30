import { createHash, randomUUID } from 'node:crypto'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import type { HdrWorkingAsset } from '../../shared/hdr'
import type { ProcessingOptions } from '../../shared/lens'
import { composeDepth } from './gpu'
import { depthAllocation } from './resources'

/** Transform only the owned working copy. Reissue the per-strip checksums used by every HDR reader. */
export async function depthHdrFile(
  input: string,
  output: string,
  asset: HdrWorkingAsset,
  options: ProcessingOptions,
) {
  const { width, height, byteLength } = asset
  if (
    byteLength !== width * height * 16 ||
    byteLength > 512 * 1024 ** 2 ||
    (await stat(input)).size !== byteLength
  )
    throw new Error('Invalid Depth Blur HDR source size.')
  depthAllocation(options.depthAdmission, byteLength * 2, 0)
  const bytes = await readFile(input)
  if (
    bytes.length !== byteLength ||
    createHash('sha256').update(bytes).digest('hex') !== asset.sha256
  )
    throw new Error('Depth Blur HDR source pixels changed.')
  await composeDepth(
    {
      width,
      height,
      data: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4),
      maskGeometry: asset.maskGeometry,
    },
    options.depthBlur,
    options.depthAdmission,
  )
  let offset = 0
  const strips = asset.strips.map((s) => {
    const data = bytes.subarray(offset, offset + s.byteLength)
    offset += s.byteLength
    return { byteLength: s.byteLength, sha256: createHash('sha256').update(data).digest('hex') }
  })
  if (offset !== byteLength) throw new Error('Invalid Depth Blur HDR strip lengths.')
  const temp = output + '.' + randomUUID()
  try {
    await writeFile(temp, bytes, { flag: 'wx' })
    await rename(temp, output)
  } finally {
    await rm(temp, { force: true })
  }
  return { ...asset, sha256: createHash('sha256').update(bytes).digest('hex'), strips }
}

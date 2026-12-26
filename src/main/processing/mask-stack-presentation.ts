import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import type { PreparedMaskPresentation } from '../../shared/hdr'
import { adjustmentPixelKey } from '../../shared/adjustments'
import { maskedTextureKey } from '../../shared/masked-texture'
import {
  PREPARED_MASK_STACK_GRID_POLICY,
  PREPARED_MASK_STACK_POLICY,
  preparedMaskStackContext,
  preparedMaskStackKey,
  type PreparedMaskStack,
  type PreparedMaskStackContext,
  type PreparedMaskStackRequest,
} from './prepared-mask-stack'

export type PreparedMaskFiles = Omit<PreparedMaskPresentation, 'candidate' | 'union'> & {
  candidate: Omit<PreparedMaskPresentation['candidate'], 'url'>
  union: Omit<PreparedMaskPresentation['union'], 'url'>
}

/** Rebind only the original full-resolution receipt to main-owned cache
 * paths. The export reader still validates the job and hashes all three
 * streams before publication. No Fit or browser pixels are eligible. */
export function leasedMaskStack(
  directory: string,
  files: PreparedMaskFiles,
  context: PreparedMaskStackContext,
): PreparedMaskStack | undefined {
  const { parent, adjustments } = context
  const texture = maskedTextureKey(adjustments)
  if (
    !texture ||
    files.parentSha256 !== parent.asset.sha256 ||
    files.pointKey !== adjustmentPixelKey(adjustments) ||
    files.context !== preparedMaskStackContext(context)
  )
    return
  const stack: PreparedMaskStack = {
    key: files.key,
    policy: PREPARED_MASK_STACK_POLICY,
    state: 'complete',
    consumed: files.consumed,
    gridPolicy: PREPARED_MASK_STACK_GRID_POLICY,
    domain: context.domain,
    parent,
    context: files.context,
    textureIdentity: createHash('sha256').update(texture).digest('hex'),
    candidate: {
      path: join(directory, 'mask-stack.f32'),
      width: parent.asset.width,
      height: parent.asset.height,
      byteLength: files.candidate.byteLength,
      sha256: files.candidate.sha256,
    },
    union: {
      path: join(directory, 'mask-union.f32'),
      byteLength: files.union.byteLength,
      sha256: files.union.sha256,
    },
  }
  return preparedMaskStackKey(stack) === files.key ? stack : undefined
}

/** Hash bounded native bands for the existing browser stream-validation contract. */
async function describe(
  path: string,
  width: number,
  height: number,
  channels: number,
  expected: { byteLength: number; sha256: string },
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const file = await open(path, 'r')
  try {
    if ((await file.stat()).size !== expected.byteLength)
      throw new Error('Incomplete Texture presentation source.')
    const whole = createHash('sha256'),
      strips: { byteLength: number; sha256: string }[] = []
    const band = Buffer.alloc(width * Math.min(64, height) * channels * 4)
    for (let y = 0; y < height; y += 64) {
      signal?.throwIfAborted()
      const bytes = band.subarray(0, width * Math.min(64, height - y) * channels * 4)
      let read = 0
      while (read < bytes.length) {
        signal?.throwIfAborted()
        const next = await file.read(
          bytes,
          read,
          bytes.length - read,
          y * width * channels * 4 + read,
        )
        if (!next.bytesRead) throw new Error('Incomplete Texture presentation strip.')
        read += next.bytesRead
      }
      whole.update(bytes)
      strips.push({
        byteLength: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })
    }
    if (whole.digest('hex') !== expected.sha256)
      throw new Error('Texture presentation source changed.')
    return { byteLength: expected.byteLength, sha256: expected.sha256, strips }
  } finally {
    await file.close()
  }
}

export async function maskStackPresentationFiles(
  request: PreparedMaskStackRequest,
  pointKey: string,
  signal?: AbortSignal,
): Promise<PreparedMaskFiles> {
  const stack = request.stack,
    { width, height } = stack.candidate
  return {
    key: stack.key,
    context: stack.context,
    consumed: stack.consumed,
    parentSha256: stack.parent.asset.sha256,
    pointKey,
    candidate: await describe(stack.candidate.path, width, height, 4, stack.candidate, signal),
    union: await describe(stack.union.path, width, height, 1, stack.union, signal),
  }
}

/** Recheck a requested prefix before offering cached bytes to browser GPU retry/upload. */
export async function validateMaskStackPresentationBytes(
  directory: string,
  size: { width: number; height: number },
  files: PreparedMaskFiles,
  signal: AbortSignal,
) {
  for (const [name, descriptor, channels] of [
    ['mask-stack.f32', files.candidate, 4],
    ['mask-union.f32', files.union, 1],
  ] as const) {
    const actual = await describe(
      join(directory, name),
      size.width,
      size.height,
      channels,
      descriptor,
      signal,
    )
    if (
      actual.strips.some(
        (s, i) =>
          s.sha256 !== descriptor.strips[i]?.sha256 ||
          s.byteLength !== descriptor.strips[i]?.byteLength,
      )
    )
      throw new Error('Damaged cached Texture strip.')
  }
}

/** Prepared rendition files have their own lineage; they never enter ordinary source reuse. */
export async function validateMaskStackPresentationFiles(
  directory: string,
  size: { width: number; height: number },
  files: PreparedMaskFiles,
) {
  if (
    !files ||
    !/^[a-f0-9]{64}$/.test(files.key) ||
    !/^[a-f0-9]{64}$/.test(files.context) ||
    !/^[a-f0-9]{64}$/.test(files.parentSha256) ||
    files.consumed !== 'global-and-local-point-v1' ||
    typeof files.pointKey !== 'string'
  )
    throw new Error('Invalid Texture presentation identity.')
  for (const [name, descriptor, channels] of [
    ['mask-stack.f32', files.candidate, 4],
    ['mask-union.f32', files.union, 1],
  ] as const) {
    if (
      !descriptor ||
      descriptor.byteLength !== size.width * size.height * channels * 4 ||
      !/^[a-f0-9]{64}$/.test(descriptor.sha256) ||
      descriptor.strips.length !== Math.ceil(size.height / 64) ||
      descriptor.strips.some(
        (s, i) =>
          s.byteLength !== size.width * Math.min(64, size.height - i * 64) * channels * 4 ||
          !/^[a-f0-9]{64}$/.test(s.sha256),
      )
    )
      throw new Error('Invalid Texture presentation descriptor.')
    const file = await open(join(directory, name), 'r')
    try {
      if ((await file.stat()).size !== descriptor.byteLength)
        throw new Error('Incomplete Texture presentation file.')
    } finally {
      await file.close()
    }
  }
}

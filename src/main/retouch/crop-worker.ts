import { textureImage, sampleTexture } from './texture-worker'
import { fitRetouchColorMatch } from './color-match'
import { readHdrRetouchContext } from './hdr-context'
import { prepareMaskOutputPoint, maskOutputSize } from '../../shared/mask-geometry'
import type { RGB } from '../../shared/hdr'
import { open } from 'node:fs/promises'
import sharp from 'sharp'
import { retouchLimits, type RetouchBounds } from '../../shared/retouch'
import { maskCapabilities } from '../../shared/masks'
import { paintRetouchAlignmentGuides } from './alignment-guide'
import { validateRetouchAlignmentGuides } from '../../shared/retouch-validation'
import type {
  RetouchBaseJob,
  RetouchCropJob,
  RetouchColorMatchJob,
  RetouchCropRequest,
  RetouchCropWireResult,
  SeamProbe,
} from './crop-contract'

function png(
  data: Buffer,
  width: number,
  height: number,
  channels: 1 | 3 | 4,
  outputSide = width,
  kernel: 'lanczos3' | 'linear' = 'lanczos3',
) {
  let image = sharp(data, { raw: { width, height, channels } })
  if (outputSide !== width) {
    image = image.resize(outputSide, outputSide, { fit: 'fill', kernel })
  }
  return (channels === 1 ? image.toColourspace('b-w') : image).png().toBuffer()
}

function checkGrid(width: number, height: number) {
  if (
    !Number.isSafeInteger(width * height) ||
    width < 1 ||
    height < 1 ||
    width * height > maskCapabilities.maxBasePixels
  )
    throw new Error('This source exceeds the Retouch native coverage limit.')
}

async function base({ width, height, input }: RetouchBaseJob) {
  checkGrid(width, height)
  const data = Buffer.alloc(width * height)
  if (input.kind === 'rectangle') {
    const left = Math.floor(input.x * width),
      top = Math.floor(input.y * height)
    const right = Math.min(width, Math.ceil((input.x + input.width) * width))
    const bottom = Math.min(height, Math.ceil((input.y + input.height) * height))
    for (let y = top; y < bottom; y++) data.fill(255, y * width + left, y * width + right)
  } else {
    const { x, y, size } = input.bounds
    const pixels = Buffer.from(input.pixelsBase64, 'base64')
    if (x + size > width || y + size > height || pixels.byteLength !== size * size)
      throw new Error('Saved Retouch coverage no longer matches the source.')
    for (let row = 0; row < size; row++)
      data.set(pixels.subarray(row * size, (row + 1) * size), (y + row) * width + x)
  }
  return (await png(data, width, height, 1)).toString('base64')
}

async function decode(data: string, width: number, height: number) {
  const result = await sharp(Buffer.from(data, 'base64'), {
    limitInputPixels: maskCapabilities.maxBasePixels,
    failOn: 'warning',
  })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (result.info.width !== width || result.info.height !== height || result.info.channels !== 1)
    throw new Error('Retouch coverage no longer matches the native source.')
  return result.data
}

function contextBounds(target: Buffer, width: number, height: number, fixed?: RetouchBounds) {
  let left = width,
    top = height,
    right = 0,
    bottom = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!target[y * width + x]) continue
      if (x < left) left = x
      if (y < top) top = y
      if (x >= right) right = x + 1
      if (y >= bottom) bottom = y + 1
    }
  }
  if (right <= left || bottom <= top) throw new Error('Paint or select an area to retouch.')
  if (fixed) {
    if (
      left < fixed.x ||
      top < fixed.y ||
      right > fixed.x + fixed.size ||
      bottom > fixed.y + fixed.size
    )
      throw new Error(
        'The edited area extends beyond the saved patch. Prepare new context to regenerate.',
      )
    return fixed
  }
  const span = Math.max(right - left, bottom - top)
  const { contextSide, nativeContextSide } = retouchLimits
  const native = span <= contextSide
  const max = Math.min(native ? contextSide : nativeContextSide, width, height)
  if (span > max)
    throw new Error(
      'Select a smaller area. Retouch supports a native square up to 3,072 pixels per side.',
    )
  const desired = native ? Math.ceil(span * 1.5) : span + 2 * Math.min(256, Math.ceil(span / 8))
  const size = Math.min(max, Math.max(32, desired))
  return {
    size,
    x: Math.max(0, Math.min(width - size, Math.floor((left + right - size) / 2))),
    y: Math.max(0, Math.min(height - size, Math.floor((top + bottom - size) / 2))),
  }
}

async function context(
  path: string,
  width: number,
  height: number,
  bounds: RetouchBounds,
  providerSide: number,
) {
  const pixels = Buffer.alloc(bounds.size * 16)
  const rgb = Buffer.alloc(bounds.size * bounds.size * 3)
  const source = await open(path, 'r')
  try {
    if ((await source.stat()).size !== width * height * 16)
      throw new Error('The Retouch native source changed.')
    const chunk = Buffer.alloc(1024 * 1024)
    for (let offset = 0; offset < width * height * 16; offset += chunk.length) {
      const length = Math.min(chunk.length, width * height * 16 - offset)
      if ((await source.read(chunk, 0, length, offset)).bytesRead !== length)
        throw new Error('The Retouch native source ended early.')
      for (let alpha = 12; alpha < length; alpha += 16)
        if (chunk.readFloatLE(alpha) !== 1)
          throw new Error('Retouch requires an opaque SDR source.')
    }
    for (let y = 0; y < bounds.size; y++) {
      const position = ((bounds.y + y) * width + bounds.x) * 16
      if ((await source.read(pixels, 0, pixels.length, position)).bytesRead !== pixels.length)
        throw new Error('The Retouch native source ended early.')
      for (let x = 0; x < bounds.size; x++) {
        for (let channel = 0; channel < 3; channel++) {
          const value = Math.min(1, Math.max(0, pixels.readFloatLE(x * 16 + channel * 4)))
          const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
          rgb[(y * bounds.size + x) * 3 + channel] = Math.round(srgb * 255)
        }
      }
    }
  } finally {
    await source.close()
  }
  return png(rgb, bounds.size, bounds.size, 3, providerSide)
}

async function seamProbes(
  job: RetouchCropJob,
  bounds: RetouchBounds,
  coverage: Buffer,
  target: Buffer,
  protect: Buffer,
): Promise<SeamProbe[]> {
  const { size } = bounds
  const geometry = job.hdrSource?.geometry
  const map = geometry && prepareMaskOutputPoint(geometry)
  const output = geometry ? maskOutputSize(geometry) : job
  const file = await open(job.sourcePath, 'r')
  const pixel = Buffer.alloc(16)
  const probes: SeamProbe[] = []
  const read = async (x: number, y: number): Promise<RGB | undefined> => {
    const nativeX = bounds.x + x + 0.5
    const nativeY = bounds.y + y + 0.5
    const point = map
      ? map({ x: nativeX / job.width, y: nativeY / job.height })
      : { x: nativeX, y: nativeY }
    if (!point || point.x < 0 || point.y < 0 || point.x >= output.width || point.y >= output.height)
      return
    const i = Math.floor(point.y) * output.width + Math.floor(point.x)
    if ((await file.read(pixel, 0, pixel.length, i * 16)).bytesRead !== pixel.length)
      throw new Error('The native Retouch seam source ended early.')
    const rgb: RGB = [pixel.readFloatLE(0), pixel.readFloatLE(4), pixel.readFloatLE(8)]
    if (rgb.every((value) => Number.isFinite(value) && value > 0 && value < (geometry ? 32 : 1)))
      return rgb
  }
  const clean = (i: number) => target[i] === 0 && protect[i] === 0
  try {
    const stride = Math.max(1, Math.ceil(size / 512))
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        const i = y * size + x
        if (coverage[i] < 64 || protect[i]) continue
        const core = target[i] >= 200
        if (!core && !clean(i)) continue
        for (const [dx, dy] of seamDirections) {
          if ((dx ? y : x) % stride) continue
          const neighbor = i + dx + dy * size
          if (core ? target[neighbor] >= 200 : coverage[neighbor] >= 64) continue
          // Antialiased selections can have several partly covered pixels between
          // the repair core and clean source. Find a clean pair on the same ray.
          let distance = 1
          const room = dx < 0 ? x : dx > 0 ? size - 1 - x : dy < 0 ? y : size - 1 - y
          const limit = Math.min(8, room - 1)
          const step = dx + dy * size
          while (distance <= limit && !clean(i + distance * step)) distance++
          if (distance > limit || !clean(i + (distance + 1) * step)) continue
          const near = await read(x + dx * distance, y + dy * distance)
          const far = await read(x + dx * (distance + 1), y + dy * (distance + 1))
          if (
            !near ||
            !far ||
            near.some((value, c) => Math.abs(value - far[c]) * distance > 0.08 * value)
          )
            continue
          const reference = core
            ? (near.map((value, c) => value + distance * (value - far[c])) as RGB)
            : await read(x, y)
          if (reference) probes.push({ x: (x + 0.5) / size, y: (y + 0.5) / size, reference })
          if (probes.length >= 8192) return []
          break
        }
      }
    }
    return probes
  } finally {
    await file.close()
  }
}

const seamDirections = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const

async function crop(job: RetouchCropJob): Promise<RetouchCropWireResult> {
  const { width, height } = job
  checkGrid(width, height)
  validateRetouchAlignmentGuides(job.alignmentGuides)
  const target = await decode(job.target, width, height)
  const bounds = contextBounds(target, width, height, job.bounds)
  const protect = job.protect ? await decode(job.protect, width, height) : undefined
  const targetUnfeathered =
    job.targetUnfeathered === job.target
      ? target
      : await decode(job.targetUnfeathered, width, height)
  const protectUnfeathered =
    job.protectUnfeathered === job.protect
      ? protect
      : job.protectUnfeathered
        ? await decode(job.protectUnfeathered, width, height)
        : undefined
  const { x, y, size } = bounds
  const providerSide = Math.min(size, retouchLimits.contextSide)
  const coverage = Buffer.alloc(size * size)
  const savedTarget = Buffer.alloc(size * size)
  const savedProtect = Buffer.alloc(size * size)
  const guide = Buffer.alloc(size * size * 3)
  const targetOverlay = Buffer.alloc(size * size * 4)
  const protectOverlay = Buffer.alloc(size * size * 4)
  let hasCoverage = false
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const source = (y + row) * width + x + column
      const index = row * size + column
      const p = protect?.[source] ?? 0
      const t = target[source]
      const weight = Math.round((t * (255 - p)) / 255)
      coverage[index] = weight
      hasCoverage ||= weight !== 0
      savedTarget[index] = targetUnfeathered[source]
      savedProtect[index] = protectUnfeathered?.[source] ?? 0
      guide[index * 3] = weight
      guide[index * 3 + 1] = p
      targetOverlay[index * 4 + 3] = t
      protectOverlay[index * 4 + 3] = p
    }
  }
  if (!hasCoverage)
    throw new Error('Protect covers the selected area. Leave some area available for Retouch.')
  let guidePng: Buffer
  if (job.alignmentGuides?.length) {
    const rgb =
      providerSide === size
        ? guide
        : await sharp(guide, { raw: { width: size, height: size, channels: 3 } })
            .resize(providerSide, providerSide, { fit: 'fill', kernel: 'linear' })
            .raw()
            .toBuffer()
    if (
      !paintRetouchAlignmentGuides(
        rgb,
        providerSide,
        { width, height, bounds },
        job.alignmentGuides,
      )
    )
      throw new Error('Draw at least one Retouch alignment guide across the repair area.')
    guidePng = await png(rgb, providerSide, providerSide, 3)
  } else {
    guidePng = await png(guide, size, size, 3, providerSide, 'linear')
  }
  const hdr = job.hdrSource
    ? await readHdrRetouchContext(job.sourcePath, job.hdrSource, bounds, providerSide)
    : undefined
  const contextPng = hdr
    ? await png(hdr.rgb, providerSide, providerSide, 3)
    : await context(job.sourcePath, width, height, bounds, providerSide)
  return {
    bounds,
    probes: await seamProbes(job, bounds, coverage, savedTarget, savedProtect),
    providerSide,
    ...(hdr ? { hdr: hdr.mapping } : {}),
    context: contextPng.toString('base64'),
    guide: guidePng.toString('base64'),
    targetOverlay: (await png(targetOverlay, size, size, 4)).toString('base64'),
    protectOverlay: (await png(protectOverlay, size, size, 4)).toString('base64'),
    coverage: coverage.toString('base64'),
    target: savedTarget.toString('base64'),
    protect: savedProtect.toString('base64'),
  }
}

async function matchColor(job: RetouchColorMatchJob) {
  const bytes = (value: string) => Buffer.from(value, 'base64')
  const colorMatch = await fitRetouchColorMatch({
    probes: job.probes,
    contextPng: bytes(job.contextPng),
    candidatePng: bytes(job.candidatePng),
    coverage: bytes(job.coverage),
    target: bytes(job.target),
    protect: bytes(job.protect),
    nativeSide: job.nativeSide,
    hdr: job.hdr,
  })
  return { colorMatch: colorMatch ?? null }
}

function run(job: RetouchCropRequest) {
  switch (job.kind) {
    case 'texture-image':
      return textureImage(job)
    case 'texture-sample':
      return sampleTexture(job)
    case 'base':
      return base(job)
    case 'crop':
      return crop(job)
    case 'color-match':
      return matchColor(job)
  }
}

process.once('message', (job: RetouchCropRequest) => {
  const send = (message: object) => process.send?.(message, () => process.disconnect?.())
  void run(job).then(
    (result) => send({ result }),
    (error) => send({ error: error instanceof Error ? error.message : String(error) }),
  )
})

import { open } from 'node:fs/promises'
import sharp from 'sharp'
import { maskCapabilities } from '../../shared/masks'
import {
  textureExtent,
  textureRect,
  validateTextureSuggestion,
  type RetouchTextureRecipe,
  type TextureRect,
} from '../../shared/retouch-texture'
import type { TextureImageJob, TextureSampleJob, TextureMasks } from './crop-contract'

function nativeGrid(width: number, height: number) {
  if (
    ![width, height].every((n) => Number.isSafeInteger(n) && n > 0) ||
    width * height > maskCapabilities.maxBasePixels
  )
    throw new Error('Invalid native texture grid.')
}

async function maskPlanes(
  masks: string[],
  box: TextureRect,
  outputWidth: number,
  outputHeight: number,
) {
  const [left, top, width, height] = box
  const plane = Buffer.alloc(outputWidth * outputHeight)
  for (const mask of new Set(masks)) {
    const data = await sharp(Buffer.from(mask, 'base64'), {
      limitInputPixels: maskCapabilities.maxBasePixels,
    })
      .extract({ left, top, width, height })
      .resize(outputWidth, outputHeight, { fit: 'fill', kernel: 'nearest' })
      .toColourspace('b-w')
      .raw()
      .toBuffer()
    if (data.length !== plane.length) throw new Error('Invalid frozen texture mask.')
    for (let i = 0; i < plane.length; i++) plane[i] = Math.max(plane[i], data[i])
  }
  return plane
}

async function readGrid(
  path: string,
  width: number,
  height: number,
  box: TextureRect,
  outW: number,
  outH: number,
) {
  nativeGrid(width, height)
  if (!textureRect(box, width, height) || outW > box[2] || outH > box[3])
    throw new Error('Invalid texture inspection box.')
  const pixels = Buffer.alloc(outW * outH * 4)
  const row = Buffer.allocUnsafe(box[2] * 16)
  const file = await open(path, 'r')
  try {
    if ((await file.stat()).size !== width * height * 16)
      throw new Error('The frozen texture source changed.')
    for (let y = 0; y < outH; y++) {
      const sy = box[1] + Math.floor(((y + 0.5) * box[3]) / outH)
      if (
        (await file.read(row, 0, row.length, (sy * width + box[0]) * 16)).bytesRead !== row.length
      )
        throw new Error('Incomplete native texture source.')
      for (let x = 0; x < outW; x++) {
        const index = Math.floor(((x + 0.5) * box[2]) / outW) * 16,
          out = (y * outW + x) * 4
        if (row.readFloatLE(index + 12) !== 1)
          throw new Error('Texture requires opaque SDR pixels.')
        for (let c = 0; c < 3; c++) {
          const v = Math.max(0, Math.min(1, row.readFloatLE(index + c * 4)))
          pixels[out + c] = Math.round(
            255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
          )
        }
        pixels[out + 3] = 255
      }
    }
  } finally {
    await file.close()
  }
  return pixels
}

export async function textureImage(job: TextureImageJob) {
  const { width, height, sourcePath } = job
  const box: TextureRect = job.box ?? [0, 0, width, height]
  if (!textureRect(box, width, height) || (job.box && Math.max(box[2], box[3]) > 900))
    throw new Error('Choose a native inspection up to 900 × 900 pixels.')
  const scale = job.box ? 1 : Math.min(1, 768 / Math.max(width, height))
  const w = Math.max(1, Math.round(box[2] * scale)),
    h = Math.max(1, Math.round(box[3] * scale))
  const data = await readGrid(sourcePath, width, height, box, w, h)
  if (job.masks) {
    const [target, protect] = await Promise.all(
      [job.masks.target, job.masks.protect].map((m) => maskPlanes(m, box, w, h)),
    )
    for (let i = 0; i < w * h; i++) {
      const t = (target[i] / 255) * 0.65,
        p = (protect[i] / 255) * 0.8
      for (let c = 0; c < 3; c++)
        data[i * 4 + c] = Math.round(
          (data[i * 4 + c] * (1 - t) + (c === 0 ? 255 * t : 0)) * (1 - p) + (c === 1 ? 255 * p : 0),
        )
    }
  }
  return (
    await sharp(data, { raw: { width: w, height: h, channels: 4 } })
      .removeAlpha()
      .png()
      .toBuffer()
  ).toString('base64')
}

function forbidden(masks: TextureMasks, box: TextureRect) {
  return maskPlanes([...masks.target, ...masks.protect], box, box[2], box[3])
}
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
function mirror(v: number, size: number) {
  const end = size - 1
  return end - Math.abs(v - 2 * end * Math.floor(v / (2 * end)) - end)
}

export async function sampleTexture(job: TextureSampleJob) {
  const { sourcePath, width, height, masks, suggestion, bounds } = job
  nativeGrid(width, height)
  validateTextureSuggestion(suggestion, width, height, bounds)
  const { donor, target, slope } = suggestion
  if ((await forbidden(masks, donor)).some(Boolean))
    throw new Error(
      'The source rectangle crosses removal or Protect coverage. Choose clean pixels.',
    )
  const pixels = await readGrid(sourcePath, width, height, donor, donor[2], donor[3])
  const [x, y, w, h] = textureExtent(target)
  const left = Math.max(0, x - 24),
    top = Math.max(0, y - 24)
  const box: TextureRect = [
    left,
    top,
    Math.min(width, x + w + 24) - left,
    Math.min(height, y + h + 24) - top,
  ]
  const blocked = await forbidden(masks, box)
  const coverage = Buffer.from(job.coverage, 'base64')
  if (coverage.length !== bounds.size ** 2) throw new Error('Invalid frozen repair coverage.')
  const covered = (a: number, b: number) =>
    a >= bounds.x &&
    b >= bounds.y &&
    a < bounds.x + bounds.size &&
    b < bounds.y + bounds.size &&
    coverage[(b - bounds.y) * bounds.size + a - bounds.x] > 0
  // Scan polygon spans so a target over only protected pixels cannot produce a candidate.
  let overlap = false
  for (
    let row = Math.max(y, bounds.y);
    row < Math.min(y + h, bounds.y + bounds.size) && !overlap;
    row++
  ) {
    const intersections: number[] = []
    for (let i = 0, j = target.length - 1; i < target.length; j = i++) {
      const [ax, ay] = target[j],
        [bx, by] = target[i]
      if (ay > row + 0.5 !== by > row + 0.5)
        intersections.push(ax + ((bx - ax) * (row + 0.5 - ay)) / (by - ay))
    }
    intersections.sort((a, b) => a - b)
    for (let i = 0; i + 1 < intersections.length && !overlap; i += 2) {
      for (
        let col = Math.max(bounds.x, Math.ceil(intersections[i] - 0.5));
        col < Math.min(bounds.x + bounds.size, intersections[i + 1] - 0.5);
        col++
      )
        if (covered(col, row)) {
          overlap = true
          break
        }
    }
  }
  if (!overlap) throw new Error('The proposed polygon contains no editable repair pixels.')
  // Fit the trial's two bounded median color offsets on sparse intact pixels by the repair.
  const offsets = [
    [[], [], []],
    [[], [], []],
  ] as number[][][]
  const stride = Math.max(3, Math.ceil(Math.max(w, h) / 200))
  const dx = donor[0] - x + (donor[2] - w) / 2,
    dy = donor[1] - y + (donor[3] - h) / 2
  const source = await readGrid(sourcePath, width, height, box, box[2], box[3])
  for (let b = top; b < top + box[3]; b += stride)
    for (let a = left; a < left + box[2]; a += stride) {
      const i = (b - top) * box[2] + a - left
      if (
        blocked[i] ||
        ![
          [a - 24, b],
          [a + 24, b],
          [a, b - 24],
          [a, b + 24],
        ].some(([u, v]) => u >= x && u < x + w && v >= y && v < y + h && covered(u, v))
      )
        continue
      const sx = mirror(a + dx - donor[0], donor[2]),
        sy = mirror(b + dy + (sx + donor[0] - a - dx) * slope - donor[1], donor[3])
      const ix = Math.floor(sx),
        iy = Math.floor(sy),
        fx = sx - ix,
        fy = sy - iy
      for (let c = 0; c < 3; c++) {
        const row = (r: number) =>
          pixels[(r * donor[2] + ix) * 4 + c] * (1 - fx) +
          pixels[(r * donor[2] + Math.min(ix + 1, donor[2] - 1)) * 4 + c] * fx
        offsets[Number(a > x + w / 2)][c].push(
          source[i * 4 + c] - (row(iy) * (1 - fy) + row(Math.min(iy + 1, donor[3] - 1)) * fy),
        )
      }
    }
  const sides = offsets.map((channels) =>
    channels[0].length < 5
      ? undefined
      : (channels.map((values) =>
          clamp(values.sort((a, b) => a - b)[values.length >> 1], -32, 32),
        ) as [number, number, number]),
  )
  const recipe: RetouchTextureRecipe = {
    version: 1,
    target,
    donor,
    slope,
    leftBias: sides[0] ?? sides[1] ?? [0, 0, 0],
    rightBias: sides[1] ?? sides[0] ?? [0, 0, 0],
  }
  return { recipe, pixels: pixels.toString('base64') }
}

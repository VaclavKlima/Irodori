import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import sharp from 'sharp'

sharp.concurrency(1)
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'))
export const saveJson = (file, value) =>
  writeFile(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' })

export function rect(box, width, height) {
  assert(
    Array.isArray(box) && box.length === 4 && box.every(Number.isSafeInteger),
    'Use integer [x,y,width,height].',
  )
  const [x, y, w, h] = box
  assert(
    x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height,
    'Rectangle is outside the native frame.',
  )
  return { left: x, top: y, width: w, height: h }
}

export const rgb = (input) =>
  sharp(input, { limitInputPixels: 48_000_000 }).toColourspace('srgb').removeAlpha().raw()
export const pixels = (data, frame) =>
  sharp(data, { raw: { width: frame.width, height: frame.height, channels: 3 } })

async function mask(file, box, width, height) {
  const plane = Buffer.alloc(width * height)
  if (!file) return plane
  const bytes = file.endsWith('.r8')
    ? await readFile(file)
    : await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true })
  if (bytes.info)
    assert(
      bytes.info.width === box.width && bytes.info.height === box.height,
      'Mask grid mismatch.',
    )
  const data = bytes.data ?? bytes
  assert.equal(data.length, box.width * box.height, 'Incorrect R8 size.')
  for (let row = 0; row < box.height; row++) {
    data.copy(plane, (row + box.top) * width + box.left, row * box.width, (row + 1) * box.width)
  }
  return plane
}

export async function loadFrame(manifest) {
  const spec = await readJson(manifest)
  const file = (name) => resolve(dirname(manifest), name)
  const {
    data: source,
    info: { width, height },
  } = await rgb(file(spec.source)).toBuffer({ resolveWithObject: true })
  const saved = await rgb(file(spec.fill)).toBuffer({ resolveWithObject: true })
  assert(saved.info.width === width && saved.info.height === height, 'Saved fill grid mismatch.')
  const box = rect(spec.maskRect ?? [0, 0, width, height], width, height)
  const coverage = await mask(file(spec.coverage), box, width, height)
  const protect = await mask(spec.protect && file(spec.protect), box, width, height)
  const hashes = Object.fromEntries(
    Object.entries({ source, fill: saved.data, coverage, protect }).map(([k, v]) => [k, hash(v)]),
  )
  const revision = hash(JSON.stringify([spec.photo, width, height, hashes]))
  const frame = {
    photo: spec.photo,
    revision,
    hashes,
    source,
    fill: saved.data,
    coverage,
    protect,
    width,
    height,
    detail: spec.detail,
    task: spec.task,
    marking: spec.marking,
  }
  const detail = rect(frame.detail, width, height)
  assert(detail.width <= 900 && detail.height <= 900, 'The native detail exceeds 900 px.')
  const checked = verifyPixels(frame, frame.fill)
  assert(checked.covered > 0, 'Empty effective coverage.')
  return frame
}

// Decode the emitted PNG before calling this check. Compare independently with both original and saved fill.
export function verifyPixels(frame, candidate, touched) {
  const { source, fill, coverage, protect, width, height } = frame
  assert.equal(candidate.length, width * height * 3)
  let zero = 0,
    protectedPixels = 0,
    covered = 0,
    changed = 0
  for (let i = 0; i < coverage.length; i++) {
    const locked = !coverage[i] || protect[i] === 255
    if (!coverage[i]) zero++
    if (protect[i] === 255) protectedPixels++
    if (!locked) covered++
    const j = i * 3
    for (let c = 0; c < 3; c++) {
      if (locked && candidate[j + c] !== source[j + c])
        throw Error('Decoded pixels differ from the original outside repair or under Protect.')
      if (touched && !touched[i] && candidate[j + c] !== fill[j + c])
        throw Error('Decoded pixels changed outside the proposal.')
    }
    if (
      candidate[j] !== fill[j] ||
      candidate[j + 1] !== fill[j + 1] ||
      candidate[j + 2] !== fill[j + 2]
    )
      changed++
  }
  return { zero, protectedPixels, covered, changed }
}

export function maskBounds(frame) {
  let left = frame.width,
    top = frame.height,
    right = -1,
    bottom = -1
  for (let y = 0; y < frame.height; y++)
    for (let x = 0; x < frame.width; x++) {
      const i = y * frame.width + x
      if (!frame.coverage[i] || frame.protect[i] === 255) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  return [left, top, right - left + 1, bottom - top + 1]
}

export async function view(frame, data, box = null, overlay = false, maxSide = 768) {
  const area = rect(box ?? [0, 0, frame.width, frame.height], frame.width, frame.height)
  let pipeline = pixels(data, frame).extract(area)
  if (overlay) {
    const rgba = Buffer.alloc(area.width * area.height * 4)
    for (let y = 0; y < area.height; y++)
      for (let x = 0; x < area.width; x++) {
        const k = 4 * (y * area.width + x),
          i = (y + area.top) * frame.width + x + area.left
        const p = frame.protect[i],
          a = frame.coverage[i]
        rgba[k] = p ? 0 : 255
        rgba[k + 1] = p ? 255 : 58
        rgba[k + 2] = 46
        rgba[k + 3] = Math.round(Math.max(p, a) * 0.65)
      }
    const base = await pipeline.raw().toBuffer()
    const composited = await pixels(base, area)
      .composite([{ input: rgba, raw: { width: area.width, height: area.height, channels: 4 } }])
      .removeAlpha()
      .png()
      .toBuffer()
    pipeline = sharp(composited)
  }
  if (maxSide)
    pipeline = pipeline.resize({
      width: maxSide,
      height: maxSide,
      fit: 'inside',
      withoutEnlargement: true,
    })
  return pipeline.png().toBuffer()
}

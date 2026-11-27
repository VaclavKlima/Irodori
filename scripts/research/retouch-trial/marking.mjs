// One SDR research candidate from transverse RGB profiles at two visible ends of a marking.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hash, pixels, readJson } from './frames.mjs'

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const mix = (a, b, t) => a + (b - a) * t
const smooth = (t) => t * t * (3 - 2 * t)
const margin = (width) => clamp(width * 0.7 + 2, 5, 12)
const radius = (width) => width / 2 + margin(width)

export async function markingIdentity(frame) {
  const renderer = hash(await readFile(new URL('./marking.mjs', import.meta.url)))
  const recipe = hash(
    JSON.stringify([frame.revision, frame.marking, frame.detail, frame.task, renderer]),
  )
  return { renderer, recipe }
}

// Gate the independent scorer on the exact encoded proposal and completed, revision-bound review.
export async function verifyMarkingReview(frame, directory, verdict) {
  const binding = await readJson(join(directory, 'binding.json'))
  const decision = await readJson(join(directory, 'live-receipt.json'))
  const rendering = await readJson(join(directory, 'p1.json'))
  const identity = await markingIdentity(frame)
  assert.deepEqual(binding.marking, identity)
  assert.deepEqual(rendering.marking, identity)
  assert.deepEqual(verdict.marking, identity)
  assert.equal(binding.revision, frame.revision)
  assert.equal(rendering.revision, frame.revision)
  assert.equal(verdict.revision, frame.revision)
  assert.equal(decision.status, 'completed')
  assert.deepEqual(verdict.attempts, ['p1'])
  assert.equal(hash(await readFile(join(directory, 'p1.png'))), rendering.pngSha256)
  return identity
}

function geometry(frame) {
  const { left, right } = frame.marking
  for (const anchor of [left, right]) {
    assert(
      Array.isArray(anchor) && anchor.length === 3 && anchor.every(Number.isFinite),
      'Each end needs a native column, center row and visible full width.',
    )
    const [x, y, width] = anchor
    assert(
      Number.isInteger(x) &&
        x >= 0 &&
        x < frame.width &&
        y >= 0 &&
        y < frame.height &&
        width >= 3 &&
        width <= 128,
      'Marking guide exceeds the native frame or supported width.',
    )
  }
  assert(right[0] > left[0], 'The clean ends must bracket the repair.')
  const slope = (right[1] - left[1]) / (right[0] - left[0])
  assert(Math.abs(slope) <= 1, 'This trial measures predominantly horizontal markings.')
  return { left, right, slope }
}

// Bilinear only in the transverse direction. Original samples must be wholly outside both masks.
function sample(frame, data, x, y, c, original = false) {
  const row = Math.floor(y)
  assert(
    x >= 0 && x < frame.width && row >= 0 && row + 1 < frame.height,
    'The marking profile extends beyond the photograph.',
  )
  const i = row * frame.width + x,
    j = i + frame.width
  if (original)
    assert(
      !frame.coverage[i] && !frame.coverage[j] && !frame.protect[i] && !frame.protect[j],
      'The end profile includes selected or protected original pixels.',
    )
  return mix(data[3 * i + c], data[3 * j + c], y - row)
}

function endProfile(frame, [anchorX, center, width], slope, direction) {
  const extent = radius(width),
    count = clamp(Math.round(width * 0.85), 6, 16)
  const observations = Array.from({ length: 2 * Math.ceil(extent) + 1 }, (_, i) => {
    const offset = ((i / (2 * Math.ceil(extent))) * 2 - 1) * extent
    return [0, 1, 2].map((c) => {
      const samples = []
      for (let col = 0; col < count; col++) {
        const dx = col * direction
        samples.push(
          sample(frame, frame.source, anchorX + dx, center + slope * dx + offset, c, true),
        )
      }
      samples.sort((a, b) => a - b)
      const trimmed = samples.slice(1, -1)
      return trimmed.reduce((sum, n) => sum + n, 0) / trimmed.length
    })
  })
  const last = observations.length - 1
  const contrast = observations.map((row, i) =>
    row.map((value, c) => value - mix(observations[0][c], observations[last][c], i / last)),
  )
  return { contrast, width }
}

function atOffset(profile, offset, width, c) {
  // Align both physical paint edges as well as the two outer pavement samples.
  const half = width / 2,
    absolute = Math.abs(offset)
  const mapped =
    absolute <= half
      ? ((absolute / half) * profile.width) / 2
      : profile.width / 2 + ((absolute - half) / margin(width)) * margin(profile.width)
  const last = profile.contrast.length - 1
  const j = clamp((((Math.sign(offset) * mapped) / radius(profile.width) + 1) * last) / 2, 0, last)
  const k = Math.floor(j)
  return mix(profile.contrast[k][c], profile.contrast[Math.min(k + 1, last)][c], j - k)
}

export async function renderMarking(frame) {
  const { left, right, slope } = geometry(frame)
  const a = endProfile(frame, left, slope, -1),
    b = endProfile(frame, right, slope, 1)
  const low = await pixels(frame.fill, frame)
    .blur(clamp((left[2] + right[2]) / 12, 1, 5))
    .raw()
    .toBuffer()
  const output = Buffer.from(frame.fill),
    touched = Buffer.alloc(frame.width * frame.height)
  for (let x = left[0]; x <= right[0]; x++) {
    const t = (x - left[0]) / (right[0] - left[0]),
      center = mix(left[1], right[1], t)
    const width = mix(left[2], right[2], t),
      extent = radius(width)
    const top = [0, 1, 2].map((c) => sample(frame, low, x, center - extent, c))
    const bottom = [0, 1, 2].map((c) => sample(frame, low, x, center + extent, c))
    for (let y = Math.ceil(center - extent); y <= Math.floor(center + extent); y++) {
      const i = y * frame.width + x,
        offset = y - center
      const taper = smooth(clamp((extent - Math.abs(offset)) / (0.8 * margin(width)), 0, 1))
      const alpha = (frame.coverage[i] / 255) * (1 - frame.protect[i] / 255) * taper
      if (!alpha) continue
      touched[i] = 255
      for (let c = 0; c < 3; c++) {
        const j = i * 3 + c
        const asphalt = mix(top[c], bottom[c], (offset + extent) / (2 * extent))
        const paint = mix(atOffset(a, offset, width, c), atOffset(b, offset, width, c), t)
        // Retain the saved local grain; bound residuals so a misplaced old edge is not copied in full.
        const grain = clamp(frame.fill[j] - low[j], -8, 8)
        output[j] = clamp(Math.round(mix(frame.fill[j], asphalt + paint + grain, alpha)), 0, 255)
      }
    }
  }
  return { output, touched, measuredEnds: { left, right, slope } }
}

import { test, expect } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { composeDepth, renderDepthMap } from '../src/main/depth-blur/gpu'
import {
  defaultDepthControls,
  DEPTH_MODEL,
  depthStyles,
  type DepthRender,
  type DepthStroke,
} from '../src/shared/depth-blur'
import { cropGeometry, identityCrop } from '../src/shared/crop'
import { maskCanonicalPoint, identityMaskGeometry } from '../src/shared/mask-geometry'
import { cropAdmission } from './crop-frame.helpers'

function base(width: number, height: number, values: number[]): DepthRender {
  const words = Buffer.alloc(values.length * 2)
  values.forEach((v, i) => words.writeUInt16LE(Math.round(v * 65535), i * 2))
  return {
    words: words.toString('base64'),
    edit: {
      version: 1,
      base: {
        model: DEPTH_MODEL,
        sourceHash: 'f'.repeat(64),
        hash: createHash('sha256').update(words).digest('hex'),
        photoWidth: width,
        photoHeight: height,
        width: values.length,
        height: 1,
      },
      controls: { ...defaultDepthControls },
      strokes: [],
    },
  }
}
test('freehand depth uses one continuous footprint per stroke on the native grid, with additive, sampled, restore and feathered coverage', async () => {
  const w = 32,
    h = 12,
    render = base(w, h, [0.35, 0.5]),
    a = { x: 1.5, y: 4.5 },
    b = { x: 30.5, y: 4.5 },
    g = identityMaskGeometry(w, h)
  const stroke = (
    mode: DepthStroke['mode'],
    strength: number,
    points = [a, b, a],
    feather = 0,
  ): DepthStroke => ({ id: randomUUID(), mode, strength, points, size: 4, feather })
  const read = () =>
    renderDepthMap(
      render,
      g,
      { width: w, height: h, bounds: { x: 0, y: 0, width: w, height: h } },
      cropAdmission(),
    )
  render.edit.strokes = [stroke('add', 10)]
  let map = await read()
  expect(map[4 * w + 2]).toBeCloseTo(0.45, 4)
  expect(map[4 * w + 29]).toBeCloseTo(0.6, 4)
  expect(map[8 * w + 2]).toBeCloseTo(0.35, 4)
  render.edit.strokes.push(stroke('subtract', 5))
  expect((await read())[4 * w + 2]).toBeCloseTo(0.4, 4)
  render.edit.strokes.push(stroke('add', 100), stroke('subtract', 25, [a], 100))
  map = await read()
  expect(map[4 * w + 1]).toBeCloseTo(0.75, 5)
  expect(map[4 * w + 2]).toBeCloseTo(0.875, 5)
  expect(map[4 * w + 20]).toBe(1)
  render.edit.strokes.push(
    { ...stroke('sampled', 50, [a]), sampled: 5 },
    stroke('restore', 100, [b]),
  )
  map = await read()
  expect(map[4 * w + 1]).toBeCloseTo(0.4, 4)
  expect(map[4 * w + 30]).toBeCloseTo(0.5, 4)
  render.edit.strokes.push(stroke('subtract', 100, [a]))
  expect((await read())[4 * w + 1]).toBe(0)
})

test('linear-light blur preserves HDR peaks, protects focused foreground edges and distinguishes four styles and motion angle across bands', async () => {
  const width = 512,
    height = 145,
    source = new Float32Array(width * height * 4),
    render = base(width, height, [0, 0, 1, 1])
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      source.set(
        [x === 100 && y === 127 ? 10 : 0, x < width / 2 ? 0 : 4, 0, 1],
        (y * width + x) * 4,
      )
  const original = source.slice()
  await composeDepth({ width, height, data: source }, render)
  expect(Buffer.from(source.buffer).equals(Buffer.from(original.buffer))).toBe(true)
  render.edit.controls = {
    ...defaultDepthControls,
    far: 80,
    near: 100,
    background: 100,
    foreground: 0,
  }
  const hashes = new Set<string>()
  for (const style of depthStyles) {
    render.edit.controls.style = style
    const output = original.slice()
    await composeDepth({ width, height, data: output }, render, cropAdmission())
    expect(output[(127 * width + 100) * 4]).toBeLessThan(9)
    expect(output[(127 * width + 350) * 4 + 1]).toBe(4)
    expect(output[(127 * width + 100) * 4 + 1]).toBe(0)
    if (style === 'motion') {
      expect(output[(128 * width + 100) * 4]).toBe(0)
      expect(output[(127 * width + 102) * 4]).toBeGreaterThan(0)
      render.edit.controls.angle = 90
      const vertical = original.slice()
      await composeDepth({ width, height, data: vertical }, render, cropAdmission())
      expect(vertical[(128 * width + 100) * 4]).toBeGreaterThan(0)
      expect(vertical[(127 * width + 102) * 4]).toBe(0)
    }
    hashes.add(createHash('sha256').update(Buffer.from(output.buffer)).digest('hex'))
  }
  expect(hashes.size).toBe(4)
  const edge = base(
    width,
    height,
    Array.from({ length: width }, (_, x) => Number(x >= width / 2)),
  )
  edge.edit.controls = { ...defaultDepthControls, far: 0, near: 40, foreground: 100 }
  const nearBlurred = original.slice()
  await composeDepth({ width, height, data: nearBlurred }, edge, cropAdmission())
  expect(nearBlurred[(127 * width + width / 2 - 2) * 4 + 1]).toBeGreaterThan(0)
  expect(nearBlurred[(127 * width + width / 2 - 24) * 4 + 1]).toBe(0)
  const transparent = original.slice()
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      transparent.set(x < 128 ? [10, 0, 0, 0] : [0, 0, 4, 1], (y * width + x) * 4)
  const flat = base(width, height, [0])
  flat.edit.controls = { ...defaultDepthControls, far: 100, near: 100, background: 100 }
  await composeDepth({ width, height, data: transparent }, flat, cropAdmission())
  const boundary = 4 * (width * 127 + 128)
  expect(transparent[boundary]).toBe(0)
  expect(transparent[boundary + 2]).toBeCloseTo(4, 5)
  expect(transparent[boundary + 3]).toBeGreaterThan(0)
  expect(transparent[boundary + 3]).toBeLessThan(1)
  const denied = cropAdmission()
  await expect(
    composeDepth({ width, height, data: source }, render, {
      ...denied,
      reservation: { ...denied.reservation, vramBytes: denied.policy.vram.effectiveBytes },
    }),
  ).rejects.toThrow(/budget/)
})

test('crop, rotation and lens correction register native brush samples to the canonical photograph', async () => {
  const w = 80,
    h = 100
  const crop = cropGeometry(
    { width: 72, height: 90 },
    { ...identityCrop, quarterTurns: 1, angle: 3, width: 0.8, height: 0.8 },
  )
  const geometry = {
    ...identityMaskGeometry(w, h),
    sourceWidth: h,
    sourceHeight: w,
    flip: 5,
    correction: {
      width: 90,
      height: 72,
      left: 5,
      top: 4,
      distortion: Array.from({ length: 4096 }, (_, i) => 0.91 + (0.06 * i) / 4095),
    },
    crop,
  }
  const render = base(w, h, [0, 1])
  const point = { x: 12.5, y: 17.5 }
  const normalized = maskCanonicalPoint(point, geometry)
  const read = () =>
    renderDepthMap(
      render,
      geometry,
      { width: 1, height: 1, bounds: { x: 12, y: 17, width: 1, height: 1 } },
      cropAdmission(),
    )
  expect((await read())[0]).toBeCloseTo(Math.min(1, Math.max(0, normalized.x * 2 - 0.5)), 5)
  render.edit.strokes = [
    {
      id: randomUUID(),
      mode: 'sampled',
      sampled: 87,
      feather: 0,
      strength: 100,
      size: 1,
      points: [{ x: normalized.x * w, y: normalized.y * h }],
    },
  ]
  expect((await read())[0]).toBeCloseTo(0.87, 5)
})

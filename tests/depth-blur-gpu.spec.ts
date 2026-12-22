import { test, expect } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { composeDepth, renderDepthMap } from '../src/main/depth-blur/gpu'
import { renderInteractiveFit } from '../src/main/gpu/interactive-fit'
import { RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import { unavailableProfile } from '../src/main/processing/metadata'
import { automaticLensSettings, type ProcessingOptions } from '../src/shared/lens'
import { SDR_TARGET } from '../src/shared/hdr'
import { neutralDetailSharpening, neutralNoiseReduction } from '../src/shared/spatial-detail'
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

test('Fit samples the composed, already oriented depth frame exactly once and refuses an unblurred loan', async () => {
  const width = 256,
    height = 192
  const geometry = {
    ...identityMaskGeometry(width, height),
    sourceWidth: height,
    sourceHeight: width,
    flip: 5,
  }
  const depthBlur = base(width, height, [0])
  depthBlur.edit.controls = { ...defaultDepthControls, far: 100, near: 100, background: 100 }
  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set([i % width === 90 ? 4 : 0, 0.1, 0.2, 1], i * 4)
  const before = data.slice()
  const admission = cropAdmission()
  const signal = new AbortController().signal
  await composeDepth({ width, height, data, maskGeometry: geometry }, depthBlur, admission, signal)
  const frozen = data.slice()
  const options: ProcessingOptions = {
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: automaticLensSettings,
    revision: 1,
    workingOnly: true,
    interactiveFit: {
      viewport: { width: 48, height: 36 },
      dpr: 1,
      target: SDR_TARGET,
      crop: { ...identityCrop, width: 0.75, height: 0.75, centerX: 0.4 },
      noiseReduction: neutralNoiseReduction,
      detailSharpening: neutralDetailSharpening,
    },
  }
  const preparation = {
    originalSha256: depthBlur.edit.base.sourceHash,
    parentWorkingKey: 'b'.repeat(64),
    policy: admission.policy,
    rendererReservation: admission.reservation,
  }
  const owner = new RawGpuRenderer()
  const { device, adapter } = await owner.mergeDevice()
  const texture = device.createTexture({
    size: [width, height],
    format: 'rgba32float',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const frame = { device, adapter, width, height, flip: 0 as const, data }
  const loan = {
    device,
    adapter,
    width,
    height,
    flip: 0,
    texture,
    baseEstimatedRamBytes: 0,
    baseEstimatedGpuBytes: data.byteLength,
    adapterTextureArrayLayers: device.limits.maxTextureArrayLayers,
    correctedFenceSinceRenderStartMs: 0,
    correctedCheckedSinceRenderStartMs: 0,
  }
  const reference = async (pixels: Float32Array<ArrayBuffer>) => {
    device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 16 }, [width, height])
    return renderInteractiveFit(loan, options, geometry, preparation, signal, {})
  }
  try {
    const plain = await reference(before)
    const saved = { ...options, depthBlur, depthAdmission: admission }
    expect(
      await renderInteractiveFit(loan, saved, geometry, preparation, signal, {}),
    ).toBeUndefined()
    const fit = await renderInteractiveFit(frame, saved, geometry, preparation, signal, {})
    expect(fit?.bytes.byteLength).toBe(48 * 36 * 8)
    expect(fit?.sha256).not.toBe(plain?.sha256)
    expect(fit?.sha256).toBe((await reference(frozen))?.sha256)
    expect(Buffer.from(data.buffer).equals(Buffer.from(frozen.buffer))).toBe(true)
    const denied = {
      ...preparation,
      rendererReservation: {
        ramBytes: 0,
        vramBytes: admission.policy.vram.effectiveBytes - data.byteLength + 1,
      },
    }
    expect(await renderInteractiveFit(frame, saved, geometry, denied, signal, {})).toBeUndefined()
    expect(owner.failure).toBeUndefined()
  } finally {
    texture.destroy()
    owner.close()
  }
})

test('Photo drag kernel preserves focus occlusion and light entering from outside the crop', async () => {
  const width = 256,
    height = 128,
    n = width * height
  const render = base(width, height, [0, 0, 1, 1])
  render.edit.controls = {
    ...defaultDepthControls,
    far: 90,
    near: 100,
    background: 100,
    style: 'soft',
  }
  const input = new Float32Array(4 * n)
  for (let i = 0; i < n; i++) {
    const x = i % width
    input.set([x === 63 ? 1 : 0, x >= 150 ? 1 : 0, 0.1, 1], 4 * i)
  }
  const expected = input.slice()
  await composeDepth({ width, height, data: expected }, render, cropAdmission())
  const { depthBlurShader } = await import('../src/shared/depth-photo-wgsl')
  const { depthParameters } = await import('../src/shared/depth-map')
  const renderer = new RawGpuRenderer()
  const buffers: GPUBuffer[] = []
  try {
    const { device } = await renderer.mergeDevice()
    const make = (
      data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
      usage = GPUBufferUsage.STORAGE,
    ) => {
      const buffer = device.createBuffer({
        size: data.byteLength,
        usage: usage | GPUBufferUsage.COPY_DST,
      })
      buffers.push(buffer)
      device.queue.writeBuffer(buffer, 0, data)
      return buffer
    }
    const depths = await renderDepthMap(
      render,
      identityMaskGeometry(width, height),
      { width, height, bounds: { x: 0, y: 0, width, height } },
      cropAdmission(),
    )
    const output = make(new Float32Array(n * 4), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)
    const read = make(new Float32Array(n * 4), GPUBufferUsage.MAP_READ)
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ code: depthBlurShader(32) }),
        entryPoint: 'blur',
      },
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          make(depthParameters(render.edit, identityMaskGeometry(width, height))),
          make(input),
          make(depths),
          output,
          make(new Uint32Array([width, 0, height, height]), GPUBufferUsage.UNIFORM),
        ].map((buffer, binding) => ({ binding, resource: { buffer } })),
      }),
    )
    pass.dispatchWorkgroups(width / 8, height / 8)
    pass.end()
    encoder.copyBufferToBuffer(output, 0, read, 0, read.size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const actual = new Float32Array(read.getMappedRange())
    let error = 0,
      bleed = 0
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) error += Math.abs(expected[4 * i + c] - actual[4 * i + c])
      if (i % width < 128) bleed = Math.max(bleed, actual[4 * i + 1])
    }
    expect(bleed).toBe(0)
    expect(actual[64 * 4]).toBeGreaterThan(0)
    expect(error / (3 * n)).toBeLessThan(0.003)
    read.unmap()
  } finally {
    for (const buffer of buffers) buffer.destroy()
    renderer.close()
  }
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

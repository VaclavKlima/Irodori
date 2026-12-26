import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { GpuResourceBudgetError, RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import type { RawSource } from '../src/main/gpu/raw-source'
import { renderHdr } from '../src/main/processing/hdr-processing'
import { correctionPlan } from '../src/main/processing/lens-correction'
import { unavailableProfile } from '../src/main/processing/metadata'
import { preparedMaskStackContext } from '../src/main/processing/prepared-mask-stack'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { automaticLensSettings } from '../src/shared/lens'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'
import { textureGridFits } from '../src/main/processing/texture-grid'
import { textureFitsWithDisplay } from '../src/main/preview-types'

// Probe the real admission branch without allocating camera data or creating
// a device. Stop before the first error scope; this is not GPU evidence.
const policy = resolveResourcePolicy(
  DEFAULT_RESOURCE_SETTINGS,
  {
    ram: { totalBytes: 24 * 1024 ** 3, availableBytes: 16 * 1024 ** 3 },
    gpu: { status: 'unknown', reason: 'adapter-unverified' },
  },
  1,
)
const cap = 1024 ** 3
async function admit(
  width: number,
  height: number,
  path: 'normalized' | 'capture' | 'full',
  available = cap,
  buffer = cap,
  storage = cap,
  side = 16384,
  remainingRam = policy.ram.effectiveBytes,
) {
  const renderer = new RawGpuRenderer()
  const reached = new Error('Admitted')
  Object.assign(renderer, {
    async prepareRaw() {},
    async initialize() {
      return {
        limits: {
          maxBufferSize: buffer,
          maxStorageBufferBindingSize: storage,
          maxTextureDimension2D: side,
        },
        pushErrorScope() {
          throw reached
        },
      }
    },
  })
  const source = sensor(width, height, path !== 'full')
  const plan = correctionPlan(width, height, unavailableProfile, automaticLensSettings)
  try {
    await renderer.render(
      source,
      plan,
      undefined,
      true,
      false,
      undefined,
      undefined,
      path === 'capture'
        ? {
            captureOnly: true,
            baseEstimatedRamBytes: 0,
            signal: new AbortController().signal,
            capture: async () => {
              throw Error('Unexpected capture')
            },
          }
        : undefined,
      {
        policy,
        baseEstimatedRamBytes: 128 * 1024,
        rendererReservation: {
          ramBytes: policy.ram.effectiveBytes - remainingRam,
          vramBytes: policy.vram.effectiveBytes - available,
        },
      },
    )
    throw Error('Estimator probe reached rendering')
  } catch (error) {
    if (error === reached) return 'admitted'
    if (error instanceof GpuResourceBudgetError) return 'policy'
    if (
      error instanceof Error &&
      error.message === 'This photo exceeds the GPU processing memory limit.'
    )
      return 'limit'
    throw error
  }
}

function sensor(width: number, height: number, normalized = true): RawSource {
  return {
    width,
    height,
    rawWidth: width,
    left: 0,
    top: 0,
    flip: 0,
    pixels: Object.defineProperty(new Uint16Array(0), 'byteLength', { value: width * height * 2 }),
    cfa: [0, 1, 3, 2],
    black: [0, 0, 0, 0],
    scale: [1, 1, 1, 1],
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    normalization: !normalized
      ? undefined
      : {
          black: [0, 0, 0, 0],
          maximum: 4095,
          gains: [1, 1, 1, 1],
          restoreGain: 1,
          referenceWhite: 1,
          sourceSaturation: null,
        },
  }
}

for (const [width, height] of [
  [5472, 3648],
  [6000, 4000],
  [6240, 4160],
  [6001, 4001],
]) {
  test(`RAW admission separates capture, normalized strips and full readback at ${width}x${height}`, async () => {
    const pitch = Math.ceil((width * 16) / 256) * 256
    // Both float textures stay live. The 80-byte lens uniform and 4096
    // vec4 LUT survive the correction. SDR bindings survive only to capture.
    const corrected = pitch * height * 2 + 80 + 4096 * 16
    const capture = corrected + 288 + 3 * 8192 * 4 + 4 + 4
    const native = corrected + pitch * 128
    for (const [path, bytes] of [
      ['capture', capture],
      ['normalized', native],
    ] as const) {
      expect.soft(await admit(width, height, path, bytes), path).toBe('admitted')
      expect.soft(await admit(width, height, path, bytes - 1), path).toBe('policy')
    }
    expect(await admit(width, height, 'full')).toBe(width === 5472 ? 'admitted' : 'limit')
  })
}
test('normalized RAW admission keeps the one GiB and individual adapter limits', async () => {
  expect.soft(await admit(8192, 4031, 'normalized')).toBe('admitted')
  expect.soft(await admit(8192, 4032, 'normalized')).toBe('limit')
  expect.soft(await admit(8192, 4095, 'capture')).toBe('admitted')
  expect.soft(await admit(8192, 4096, 'capture')).toBe('limit')
  expect(await admit(8192, 5464, 'capture')).toBe('limit')
  const pixels = 5472 * 3648
  expect(await admit(5472, 3648, 'normalized', cap, pixels * 16 - 1)).toBe('limit')
  expect(await admit(5472, 3648, 'normalized', cap, cap, pixels * 4 - 1)).toBe('limit')
  expect(await admit(5472, 3648, 'normalized', cap, cap, cap, 5471)).toBe('limit')
  expect(await admit(5472, 3648, 'normalized', cap, pixels * 16, pixels * 4, 5472)).toBe('admitted')
  expect(await admit(5472, 3648, 'normalized', cap, cap, cap, 16384, 128 * 1024)).toBe('admitted')
  expect(await admit(5472, 3648, 'normalized', cap, cap, cap, 16384, 128 * 1024 - 1)).toBe('policy')
})

test('native HDR and ordered Texture still apply their separate downstream limits', async () => {
  const output = test.info().outputPath()
  // An exclusive-create collision proves the HDR guard passed without
  // writing any synthetic image data or allocating a native pixel array.
  await writeFile(join(output, 'linear.f32'), 'owned')
  const render = (width: number, height: number) =>
    renderHdr(
      'dimension-only.ARW',
      output,
      {
        metadata: { version: 1, lensProfile: unavailableProfile },
        settings: automaticLensSettings,
        processing: 'hdr-v1',
        revision: 1,
        workingOnly: true,
      },
      {
        releaseFrame() {},
        render: async () => ({
          width,
          height,
          data: Buffer.alloc(0),
          adapter: 'test',
          timings: {},
          hdrPrepared: true,
          working: {
            width,
            height,
            transform: srgbTransform,
            data: Object.defineProperty(new Float32Array(), 'byteLength', {
              value: width * height * 16,
            }),
          },
        }),
      },
      'gpu',
      undefined,
      async () => ({
        source: sensor(width, height),
        make: 'Sony',
        model: 'ZV-1A',
        inputBytes: 0,
        timings: { sourceMs: 0, validateMs: 0, receiveMs: 0, openMs: 0, unpackMs: 0 },
      }),
    )
  await expect(render(6000, 4000)).rejects.toMatchObject({ code: 'EEXIST' })
  await expect(render(6240, 4160)).rejects.toThrow(/HDR processing memory limit/)
  await expect(render(8192, 3008)).rejects.toMatchObject({ code: 'EEXIST' })
  await expect(render(8192, 3009)).rejects.toThrow(/HDR processing memory limit/)
  // Raster parents keep their original grid ceiling.
  const texture = (width: number, height: number) =>
    preparedMaskStackContext({
      domain: 'raster',
      adjustments: neutralAdjustments,
      parent: {
        identity: 'b'.repeat(64),
        asset: {
          width,
          height,
          path: join(output, 'parent.f32'),
          sha256: 'c'.repeat(64),
          byteLength: width * height * 16,
          transform: srgbTransform,
        },
      },
    })
  expect(texture(6000, 4000)).toMatch(/^[a-f0-9]{64}$/)
  expect(() => texture(6000, 4001)).toThrow(/Invalid prepared mask stack parent/)
})

test('larger scene-linear Texture needs an aligned HDR plane, strip and full overlapping budgets', () => {
  const supported = process.platform === 'darwin' && process.arch === 'arm64'
  expect(textureGridFits(6080, 4048, false)).toBe(false)
  expect(textureGridFits(6080, 4048, true)).toBe(supported)
  expect(textureGridFits(6048, 4032, true)).toBe(supported)
  expect(textureGridFits(6240, 4160, true)).toBe(false)
  expect(textureGridFits(8192, 3008, true)).toBe(supported)
  expect(textureGridFits(8192, 3009, true)).toBe(false)
  expect(textureGridFits(8193, 3008, true)).toBe(false)
  const image = { width: 6080, height: 4048 }
  const pixels = image.width * image.height
  const ram = pixels * 200 + 768 * 1024 ** 2
  const gpu = pixels * 128 + 512 * 1024 ** 2
  const admit = (ramBytes: number, vramBytes: number) =>
    textureFitsWithDisplay(image, {
      policy: {
        ...policy,
        ram: { ...policy.ram, effectiveBytes: ram + 123 },
        vram: { ...policy.vram, effectiveBytes: gpu + 456 },
      },
      reservation: { ramBytes, vramBytes },
    })
  expect(admit(123, 456)).toBe(true)
  expect(admit(124, 456)).toBe(false)
  expect(admit(123, 457)).toBe(false)
})

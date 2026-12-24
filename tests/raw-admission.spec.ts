import { expect, test } from '@playwright/test'
import { GpuResourceBudgetError, RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import type { RawSource } from '../src/main/gpu/raw-source'
import { correctionPlan } from '../src/main/processing/lens-correction'
import { unavailableProfile } from '../src/main/processing/metadata'
import { automaticLensSettings } from '../src/shared/lens'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'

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
  const source: RawSource = {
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
    normalization:
      path === 'full'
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

import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PreviewEngine } from '../src/main/preview-engine'
import { prepareDetailWorkingAsset } from '../src/main/processing/detail-preparation'
import { FIT_REDISPLAY_RESERVE } from '../src/main/preview-types'
import {
  retainedMaskBytes,
  type MaskFitSession,
} from '../src/main/processing/mask-stack-preparation'
import { RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import {
  enableFitRedisplay,
  renderInteractiveFit,
  renderMaskFit,
  redisplayFit,
  releaseFit,
} from '../src/main/gpu/interactive-fit'
import { librawDecoder } from '../src/main/processing/decoders/libraw'
import { correctionPlan } from '../src/main/processing/lens-correction'
import { unavailableProfile } from '../src/main/processing/metadata'
import { resolveWhiteBalance } from '../src/main/processing/white-balance'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { resolveResourcePolicy } from '../src/shared/resource-policy'
import { identityCrop } from '../src/shared/crop'
import { SDR_TARGET } from '../src/shared/hdr'
import { automaticLensSettings } from '../src/shared/lens'
import { identityMaskGeometry } from '../src/shared/mask-geometry'
import { neutralMaskColor, neutralMaskLight, type ResolvedMask } from '../src/shared/masks'
import { neutralDetailSharpening, neutralNoiseReduction } from '../src/shared/spatial-detail'
import { detailFrameJob } from './detail-frame.helpers'

// One genuine normalized Sony capture and an independent reduced edit lease.
// Compare the entire returned half-float plane and the three graphs, not
// just the center. This worker replay is not a pointer-to-paint benchmark.
test.describe('linear RAW lease', () => {
  test.skip(process.platform !== 'darwin', 'Mac editable Fit policy')
  for (const variant of [0, 1, 6, 12, 'feathered'] as const) {
    const count = variant === 'feathered' ? 6 : variant
    test(`Sony Fit replay with ${variant} active roots`, async () => {
      test.setTimeout(120000)
      const info = test.info()
      const signal = new AbortController().signal
      const input = 'tests/fixtures/sony-zv1.ARW'
      const session = await librawDecoder.open(input)
      const owner = new RawGpuRenderer()
      const { policy, reservation } = detailFrameJob().admission!
      const originalSha256 = createHash('sha256')
        .update(await readFile(input))
        .digest('hex')
      const samples = []
      try {
        enableFitRedisplay()
        const whiteBalance = resolveWhiteBalance(session.metadata)
        expect(whiteBalance).toBeDefined()
        session.unpack()
        const source = session.gpuSource(true)!
        expect(source.normalization).toBeDefined()
        expect(source.flip & 4).toBe(0)
        const plan = correctionPlan(
          source.width,
          source.height,
          unavailableProfile,
          automaticLensSettings,
        )
        const native = identityMaskGeometry(source.width, source.height)
        const fit = {
          viewport: { width: 1142, height: 647 },
          dpr: 2,
          target: SDR_TARGET,
          crop: identityCrop,
          noiseReduction: { ...neutralNoiseReduction, luminance: 7, chroma: 53 },
          detailSharpening: { ...neutralDetailSharpening, amount: 35, radius: 1.4, threshold: 40 },
        }
        const localMasks = Array.from({ length: count }, (_, i): ResolvedMask => ({
          enabled: true,
          inverted: false,
          name: `Region ${i + 1}`,
          head: null,
          strokes: [],
          color: neutralMaskColor,
          id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
          gradient: {
            kind: 'linear',
            start: { x: 0.06 + i * 0.04, y: 0.18 },
            end: { x: 0.88, y: 0.72 },
          },
          edge: { featherPx: i % 2 ? 0 : 5, shiftPx: 0 },
          texture: variant === 'feathered' ? 0 : i % 3 === 0 ? 12 : i % 3 === 1 ? -15 : 0,
          light: { ...neutralMaskLight, exposureEv: i === 1 ? 0.5 : 0.1 },
        }))
        const base = { mode: 'custom' as const, kelvin: 5100, tint: 2 }
        let token = ''
        let initial = ''
        const start = performance.now()
        const raw = await owner.render(
          source,
          plan,
          neutralAdjustments,
          true,
          false,
          undefined,
          undefined,
          {
            signal,
            captureOnly: true,
            baseEstimatedRamBytes: source.pixels.byteLength * 3 + plan.width * plan.height * 16,
            async capture(borrow) {
              const result = await renderInteractiveFit(
                borrow,
                {
                  metadata: { version: 1, lensProfile: unavailableProfile, whiteBalance },
                  settings: automaticLensSettings,
                  revision: 1,
                  workingOnly: true,
                  interactiveFit: fit,
                  adjustments: {
                    ...neutralAdjustments,
                    exposureEv: 0.25,
                    whiteBalance: base,
                    localMasks,
                  },
                },
                native,
                {
                  policy,
                  rendererReservation: reservation,
                  originalSha256,
                  parentWorkingKey: 'b'.repeat(64),
                },
                signal,
                {},
              )
              if (!result?.editable || !result.lease) throw Error('Missing live Fit lease')
              token = result.lease
              initial = result.sha256
            },
          },
        )
        const firstMs = performance.now() - start
        expect(raw.working).toBeUndefined()
        owner.releaseFrame()
        const atlases = watchAtlas()
        let serial = 0
        try {
          for (const [exposureEv, kelvin] of [
            [0.25, 5100],
            [1.25, 5100],
            [-0.5, 5100],
            [1.25, 5100],
            [1.25, 4200],
            [1.25, 6900],
            [1.25, 4200],
            [0.25, 5100],
          ]) {
            const edit = {
              serial: ++serial,
              revision: 1,
              exposureEv,
              whiteBalance: { ...base, kelvin },
            }
            const before = performance.now()
            const result = await redisplayFit(token, { ...fit, edit })
            const elapsed = performance.now() - before
            if (result?.status !== 'interactive-fit' || !result.pixels || !result.histogram)
              throw Error('Missing edit response')
            expect(createHash('sha256').update(result.pixels).digest('hex')).toBe(result.sha256)
            samples.push({
              serial,
              exposureEv,
              kelvin,
              elapsed,
              hash: result.sha256,
              bins: createHash('sha256').update(JSON.stringify(result.histogram)).digest('hex'),
              timings: result.timings,
              atlas: atlases.read(),
            })
          }
          expect(samples[0].hash).toBe(initial)
          expect(new Set(samples.map((s) => s.hash)).size).toBe(5)
          for (const [a, b] of [
            [0, 7],
            [1, 3],
            [4, 6],
          ]) {
            expect(samples[a].hash).toBe(samples[b].hash)
            expect(samples[a].bins).toBe(samples[b].bins)
          }
          await releaseFit(token)
          expect(await redisplayFit(token, fit)).toBeUndefined()
          expect(owner.failure).toBeUndefined()
          expect(atlases.read().retained).toBe(0)
          info.annotations.push({
            type: 'fit-replay',
            description: JSON.stringify({
              count,
              variant,
              firstMs,
              initial,
              samples,
              adapter: raw.adapter,
              closed: atlases.read(),
            }),
          })
        } finally {
          atlases.close()
        }
      } finally {
        await releaseFit()
        owner.close()
        session.close()
      }
    })
  }
})

/** Observe actual Dawn texture allocation, layer writes and retirement
 * across both devices. Do not patch the production composition path. */
function watchAtlas() {
  const live = new Map<GPUTexture, number>()
  const create = GPUDevice.prototype.createTexture
  const write = GPUQueue.prototype.writeTexture
  const destroy = GPUTexture.prototype.destroy
  let builds = 0,
    uploads = 0,
    evictions = 0,
    peakBytes = 0
  const retained = () => Array.from(live.values()).reduce((a, b) => a + b, 0)
  GPUDevice.prototype.createTexture = function (spec) {
    const texture = create.call(this, spec)
    if (texture.format === 'r8unorm') {
      builds++
      live.set(texture, texture.width * texture.height * texture.depthOrArrayLayers)
      peakBytes = Math.max(peakBytes, retained())
    }
    return texture
  }
  GPUQueue.prototype.writeTexture = function (...args) {
    if (live.has(args[0].texture)) uploads++
    return Reflect.apply(write, this, args)
  }
  GPUTexture.prototype.destroy = function () {
    if (live.delete(this)) evictions++
    destroy.call(this)
  }
  return {
    read: () => ({ builds, uploads, evictions, peakBytes, retained: retained() }),
    close() {
      GPUDevice.prototype.createTexture = create
      GPUQueue.prototype.writeTexture = write
      GPUTexture.prototype.destroy = destroy
    },
  }
}

test('selected post-Detail Fit: retained versus reacquired on intent', async () => {
  test.skip(process.platform !== 'darwin', 'Mac Fit lease')
  test.setTimeout(120000)
  const root = await mkdtemp(join(tmpdir(), 'fit-lease-'))
  const engine = new PreviewEngine(),
    owner = new RawGpuRenderer()
  const input = 'tests/fixtures/sony-zv1.ARW'
  const signal = new AbortController().signal
  const admission = {
    policy: resolveResourcePolicy(
      { version: 1, ramMiB: null, vramMiB: 6144 },
      {
        ram: { totalBytes: 24 * 1024 ** 3, availableBytes: 12 * 1024 ** 3 },
        gpu: { status: 'unknown', reason: 'unavailable' },
      },
      1,
    ),
    reservation: { ramBytes: 256 * 1024 ** 2, vramBytes: 512 * 1024 ** 2 },
  }
  try {
    const full = await engine.renderFull(input, root, undefined, {
      metadata: await engine.inspect(input),
      settings: automaticLensSettings,
      workingOnly: true,
      revision: 0,
      processing: 'hdr-v1',
    })
    const parent = await prepareDetailWorkingAsset(
      join(root, 'linear.f32'),
      {
        ...admission,
        backend: 'gpu',
        asset: full.linear!.hdr!,
        sourceIdentity: full.linear!.sha256,
        noiseReduction: { version: 1, luminance: 7, chroma: 53 },
        detailSharpening: { version: 1, amount: 35, radius: 1.4, threshold: 40 },
      },
      join(root, 'detail.f32'),
      signal,
    )
    const hdr = parent.asset
    const fit = {
      viewport: { width: 1142, height: 647 },
      dpr: 2,
      target: SDR_TARGET,
      displayed: true as const,
    }
    const job = {
      parent: {
        identity: parent.key,
        asset: {
          hdr,
          width: hdr.width,
          height: hdr.height,
          path: parent.path,
          byteLength: hdr.byteLength,
          sha256: hdr.sha256,
          maskGeometry: hdr.maskGeometry,
          transform: srgbTransform,
        },
      },
      domain: 'scene-linear' as const,
      admission,
      adjustments: {
        ...neutralAdjustments,
        maskGeometry: hdr.maskGeometry,
        localMasks: Array.from({ length: 4 }, (_, i): ResolvedMask => ({
          id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
          name: `Layer ${i}`,
          enabled: true,
          inverted: false,
          head: null,
          strokes: [],
          edge: { featherPx: 0, shiftPx: 0 },
          texture: i === 1 ? 12 : 0,
          gradient: {
            kind: 'linear',
            start: { x: 0.1 + i * 0.05, y: 0.1 },
            end: { x: 0.8, y: 0.7 },
          },
          light: { ...neutralMaskLight, exposureEv: i % 2 ? 0.3 : -0.15 },
          color: { ...neutralMaskColor, temperature: 8, saturation: 5 },
        })),
      },
      interactiveFit: {
        viewport: fit,
        revision: 1,
        originalSha256: createHash('sha256')
          .update(await readFile(input))
          .digest('hex'),
      },
    }
    enableFitRedisplay()
    const session: MaskFitSession = { key: '', edges: new Map() }
    let token = ''
    const acquire = async (tight = false) => {
      token = ''
      const reservation = tight
        ? { ramBytes: admission.policy.ram.effectiveBytes - 1, vramBytes: 0 }
        : {
            ...admission.reservation,
            ramBytes: admission.reservation.ramBytes + retainedMaskBytes({ fit: session }),
          }
      await renderMaskFit(
        owner,
        job,
        undefined,
        { ...admission, reservation },
        signal,
        session,
        true,
        async (id) => {
          token = id
        },
      )
      expect(!!token).toBe(!tight)
    }
    let serial = 0
    const edit = async () => {
      const result = await redisplayFit(token, {
        ...fit,
        edit: { revision: 1, serial: ++serial, exposureEv: 0.5, whiteBalance: { mode: 'as-shot' } },
      })
      if (result?.status !== 'interactive-fit' || !result.pixels || !result.histogram)
        throw Error('Missing replay')
      return result
    }
    const samples = []
    for (const mode of ['cold', 'retain', 'intent', 'intent', 'retain', 'retain', 'intent']) {
      if (mode === 'retain') await acquire()
      const start = performance.now()
      if (mode !== 'retain') await acquire()
      const acquired = performance.now()
      const result = await edit()
      const done = performance.now()
      samples.push({
        mode,
        acquireMs: acquired - start,
        editMs: done - acquired,
        elapsedMs: done - start,
        scratch: retainedMaskBytes({ fit: session }),
        hash: result.sha256,
        graph: createHash('sha256').update(JSON.stringify(result.histogram)).digest('hex'),
      })
      await releaseFit(token)
      expect(await redisplayFit(token, fit)).toBeUndefined()
    }
    await releaseFit()
    await acquire(true)
    expect(new Set(samples.map((s) => s.hash)).size).toBe(1)
    expect(new Set(samples.map((s) => s.graph)).size).toBe(1)
    test
      .info()
      .annotations.push({
        type: 'fit-acquisition',
        description: JSON.stringify({
          samples,
          reserve: FIT_REDISPLAY_RESERVE,
          adapter: (await owner.mergeDevice()).adapter,
        }),
      })
  } finally {
    await releaseFit()
    owner.close()
    await engine.close()
    await rm(root, { recursive: true, force: true })
  }
})

import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import {
  enableFitRedisplay,
  renderInteractiveFit,
  redisplayFit,
  releaseFit,
} from '../src/main/gpu/interactive-fit'
import { librawDecoder } from '../src/main/processing/decoders/libraw'
import { correctionPlan } from '../src/main/processing/lens-correction'
import { unavailableProfile } from '../src/main/processing/metadata'
import { resolveWhiteBalance } from '../src/main/processing/white-balance'
import { neutralAdjustments } from '../src/shared/adjustments'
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
  for (const count of [0, 1, 6, 12]) {
    test(`Sony Fit replay with ${count} active roots`, async () => {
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
          texture: i % 3 === 0 ? 12 : i % 3 === 1 ? -15 : 0,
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
        let serial = 0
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
          })
        }
        info.annotations.push({
          type: 'fit-replay',
          description: JSON.stringify({ count, firstMs, initial, samples, adapter: raw.adapter }),
        })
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
      } finally {
        await releaseFit()
        owner.close()
        session.close()
      }
    })
  }
})

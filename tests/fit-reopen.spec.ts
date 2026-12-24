import { expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FullPreviews } from '../src/main/full-previews'
import { unavailableProfile } from '../src/main/processing/metadata'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { SDR_TARGET } from '../src/shared/hdr'
import { automaticLensSettings } from '../src/shared/lens'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'
import { workingAsset } from './export.helpers'

const photoId = 'a'.repeat(64)
const image = { width: 12, height: 8 }
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

for (const change of ['stable', 'width', 'Retina scale', 'display', 'during admission'] as const) {
  test(`a delayed cached Fit rechecks its displayed extent: ${change}`, async () => {
    const root = test.info().outputPath('reopen')
    const token = randomUUID()
    const lease = randomUUID()
    const fit = { viewport: image, dpr: 1, target: SDR_TARGET, displayed: true as const }
    let target = fit.target
    const request = { id: photoId, token, fitExtent: fit, abort: new AbortController() }
    const data = Buffer.alloc(image.width * image.height * 16)
    const hdr = workingAsset(data, image.width, image.height)
    const source = {
      ...image,
      sourceKey: photoId,
      id: photoId,
      path: root,
      format: 'hdr-working' as const,
      revision: randomUUID(),
      usedAt: 0,
      pins: 0,
      invalid: false,
      variant: 'current',
      renderId: 'current',
      bytes: data.byteLength,
      placeholderBytes: 0,
      sha256: hdr.sha256,
      byteLength: data.byteLength,
      linear: { hdr, transform: srgbTransform, sha256: hdr.sha256, byteLength: data.byteLength },
    }
    const policy = resolveResourcePolicy(
      DEFAULT_RESOURCE_SETTINGS,
      {
        ram: { totalBytes: 16 * 1024 ** 3, availableBytes: 12 * 1024 ** 3 },
        gpu: { status: 'unknown', reason: 'adapter-unverified' },
      },
      1,
    )
    let dispatched!: () => void
    const sent = new Promise<void>((resolve) => {
      dispatched = resolve
    })
    const jobs: import('../src/shared/edited-view').FitViewport[] = []
    let authorizations = 0
    const offers: import('../src/shared/edited-view').InteractiveFit[] = []
    const cache = new FullPreviews(
      root,
      () => photoId,
      {
        renderFull: async () => {
          throw Error('Must not reopen the RAW')
        },
        close: async () => {},
        redisplayFit: async () => undefined,
        releaseFit: async () => {},
        async prepareMaskStack(directory, job, _signal, report) {
          const view = job.interactiveFit!.viewport
          jobs.push(view)
          try {
            if (view.displayed) await report!({ status: 'fit-source', lease, editable: true })
            else {
              const pixels = Buffer.alloc(
                view.viewport.width * view.viewport.height * view.dpr ** 2 * 8,
                41,
              )
              await writeFile(join(directory, 'interactive-fit.rgba16'), pixels)
              await report!({
                status: 'interactive-fit',
                sha256: digest(pixels),
                lease,
                editable: true,
              })
            }
            return { skipped: true, textureJobs: 0 }
          } finally {
            dispatched()
          }
        },
      },
      undefined,
      async () => ({
        processing: 'hdr-v1',
        revision: 7,
        sourceSha256: photoId,
        settings: automaticLensSettings,
        metadata: { version: 1, lensProfile: unavailableProfile },
      }),
    )
    const resize = () =>
      cache.updateFitViewport(token, { viewport: { ...image, width: 16 }, dpr: 1 })
    cache.installFirstSurface({
      target: () => target,
      policy: async () => policy,
      publish: () => {
        throw Error('Unexpected exact presentation')
      },
      sourceReady: () => {
        authorizations++
      },
    })
    cache.installDetailAdmission(async () => {
      if (change === 'during admission') resize()
      return { policy, reservation: { ramBytes: 0, vramBytes: 0 } }
    })
    try {
      await cache.open()
      Object.assign(cache, { active: request })
      cache['reopenCachedFit'](
        request,
        source,
        { sourceSha256: photoId, revision: 7 },
        neutralAdjustments,
        fit,
        (offer) => offers.push(offer),
      )
      if (change === 'width') resize()
      if (change === 'Retina scale') cache.updateFitViewport(token, { viewport: image, dpr: 2 })
      if (change === 'display') target = { ...target, generation: target.generation + 1 }
      await sent
      await cache['tail']
      expect(jobs).toHaveLength(1)
      const current = { viewport: request.fitExtent.viewport, dpr: request.fitExtent.dpr, target }
      expect(jobs[0]).toMatchObject(current)
      expect(!!jobs[0].displayed).toBe(change === 'stable')
      expect(authorizations).toBe(change === 'stable' ? 1 : 0)
      expect(offers).toHaveLength(change === 'stable' ? 0 : 1)
      if (change !== 'stable')
        expect(offers[0]).toMatchObject({
          ...current,
          requestId: token,
          editable: true,
          revision: 7,
        })
      expect(source.pins).toBe(0)
    } finally {
      await cache.close()
    }
  })
}

import { expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { FullPreviews } from '../src/main/full-previews'
import { unavailableProfile } from '../src/main/processing/metadata'
import { WorkScheduler } from '../src/main/work-scheduler'
import { diskViewRef, editedView } from '../src/shared/edited-recipe'
import { SDR_TARGET } from '../src/shared/hdr'
import { automaticLensSettings } from '../src/shared/lens'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'
import { contentRgbHistogram } from '../src/shared/rgb-histogram'

// Exercise the real async-context, scheduling, checksum and publication paths.
// Only the RAW processor and the live renderer's resource receipts are stand-ins.
const ids = Array.from({ length: 10 }, (_, i) => String(i).repeat(64))
const extent = { viewport: { width: 16, height: 8 }, dpr: 1 }
const recipe = (photoId: string, revision: number) => ({ photoId, key: `recipe-${revision}` })
const view = (id: string, revision: number) =>
  diskViewRef(
    editedView(
      recipe(id, revision),
      extent.viewport,
      { fit: true, x: 0, y: 0, scale: 1 },
      SDR_TARGET,
      extent.dpr,
    )!,
  )

async function queueFixture() {
  const scheduler = new WorkScheduler()
  const policy = resolveResourcePolicy(
    DEFAULT_RESOURCE_SETTINGS,
    {
      ram: { totalBytes: 16 * 1024 ** 3, availableBytes: 8 * 1024 ** 3 },
      gpu: { status: 'unknown', reason: 'adapter-unverified' },
    },
    1,
  )
  const revisions = new Map<string, number>()
  const identity = (id: string) => ({ sourceSha256: id, revision: revisions.get(id) ?? 0 })
  const starts: string[] = []
  const admissions: (string | undefined)[] = []
  let admissionHook: (() => void) | undefined
  let resolutions = 0
  const instance = new FullPreviews(
    test.info().outputPath('queue'),
    (id) => id,
    {
      async renderFull() {
        throw new Error('Unexpected full request')
      },
      async renderSavedFit(id, directory, signal, options, publish) {
        starts.push(`${id[0]}:${options.revision}`)
        signal.throwIfAborted()
        const pixels = Buffer.alloc(16 * 8 * 8, options.revision)
        const histogram = contentRgbHistogram(SDR_TARGET)
        for (const channel of histogram.rgb) channel[options.revision] = 128
        await writeFile(join(directory, 'interactive-fit.rgba16'), pixels)
        await publish({
          status: 'interactive-fit',
          histogram,
          sha256: createHash('sha256').update(pixels).digest('hex'),
        })
      },
      close: async () => {},
    },
    undefined,
    async (id) => ({
      ...identity(id),
      processing: 'hdr-v1',
      settings: automaticLensSettings,
      metadata: { version: 1, lensProfile: unavailableProfile, hdrEligible: true },
    }),
    undefined,
    scheduler,
    identity,
  )
  instance.installFirstSurface({
    policy: async () => policy,
    target: () => SDR_TARGET,
    publish: () => {
      throw new Error('Saved previews must not publish into the editor')
    },
  })
  instance.installDetailAdmission(async () => {
    admissions.push(scheduler.waitingReason)
    admissionHook?.()
    return { policy, reservation: { ramBytes: 0, vramBytes: 0 } }
  })
  await instance.open()
  const token = randomUUID()
  Object.assign(instance, { active: { token, id: ids[9], abort: new AbortController() } })
  instance.updateFitViewport(token, extent)
  const save = (photos: string[], revision: number) =>
    scheduler.run('interactive', () =>
      scheduler.mutate(async () => {
        for (const id of photos) {
          revisions.set(id, revision)
          instance.settingsChanged(id)
          instance.queueSavedFit(id, revision, () => {
            resolutions++
            return recipe(id, revision)
          })
        }
      }),
    )
  async function hit(id: string, revision: number) {
    const saved = await instance.getEditedView(await view(id, revision))
    return saved?.provisional && saved.pixels?.[0] === revision && saved.bins?.[revision] === 128
  }
  return {
    instance,
    scheduler,
    admissions,
    starts,
    save,
    hit,
    resolutions: () => resolutions,
    onAdmission: (hook?: () => void) => {
      admissionHook = hook
    },
  }
}

for (const busy of ['drag', 'lease', 'speculation', 'free']) {
  test(`saved Fits wait for ${busy} and publish six independently verified hits`, async () => {
    const f = await queueFixture()
    const photos = ids.slice(0, 6)
    const idle = randomUUID()
    const token = f.instance['active']!.token
    try {
      await f.save(photos, 1)
      if (busy === 'drag') f.scheduler.activity('slider', true)
      if (busy === 'speculation')
        Object.assign(f.instance, { idle: { token: idle, abort: new AbortController() } })
      if (busy === 'lease') Object.assign(f.instance['active']!, { fit: { lease: randomUUID() } })
      if (busy !== 'free') {
        // Cross the real one-second quiet deadline. Calling the drain directly
        // would miss a timer inheriting the interactive mutation's priority.
        await wait(1250)
        expect.soft(f.admissions).toEqual([])
        expect.soft(f.starts).toEqual([])
        expect.soft(f.resolutions()).toBeLessThanOrEqual(1)
        f.scheduler.activity('slider', false)
        if (busy === 'lease') await f.instance.releaseDisplayFit(token)
        if (busy === 'speculation') await f.instance.release(idle)
      }
      await expect
        .poll(async () => Promise.all(photos.map((id) => f.hit(id, 1))))
        .toEqual(photos.map(() => true))
      expect(f.starts).toEqual(photos.map((id) => `${id[0]}:1`))
      expect(f.admissions).toEqual(photos.map(() => undefined))
    } finally {
      f.scheduler.activity('slider', false)
      await f.instance.close()
      f.scheduler.close()
    }
  })
}

test('a drag during saved Fit admission leaves only the newest eight revisions eligible', async () => {
  const f = await queueFixture()
  const photos = ids.slice(0, 9)
  try {
    f.onAdmission(() => f.scheduler.activity('slider', true))
    await f.save(photos, 1)
    await expect.poll(() => f.admissions.length).toBe(1)
    expect(f.starts).toEqual([])
    f.onAdmission()
    await f.save([photos[1]], 2)
    f.scheduler.activity('slider', false)
    await expect.poll(() => f.hit(photos[1], 2)).toBe(true)
    expect(await f.hit(photos[1], 1)).toBeFalsy()
    expect(await f.hit(photos[0], 1)).toBeFalsy()
    expect(f.starts).toEqual([...photos.slice(2).map((id) => `${id[0]}:1`), '1:2'])
  } finally {
    f.scheduler.activity('slider', false)
    await f.instance.close()
    f.scheduler.close()
  }
})

test('closing a deferred saved Fit batch cancels the waiter and never starts the GPU', async () => {
  const f = await queueFixture()
  try {
    await f.save(ids.slice(0, 6), 1)
    f.scheduler.activity('slider', true)
    await wait(1150)
    await f.instance.close()
    f.scheduler.activity('slider', false)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(f.admissions).toEqual([])
    expect(f.starts).toEqual([])
    expect(f.instance['savedFits'].size).toBe(0)
  } finally {
    f.scheduler.close()
  }
})

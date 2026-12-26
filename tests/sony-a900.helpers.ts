import { expect, test, type Page } from '@playwright/test'
import {
  DEFAULT_RESOURCE_SETTINGS,
  RESOURCE_UNKNOWN_GPU_BYTES,
} from '../src/shared/resource-policy'
import { assertHdrMemory, readHdrMemory } from './hdr-memory-policy.helpers'

export const automaticA900 = process.env.IRODORI_A900_AUTOMATIC === '1'

export async function a900Policy(page: Page) {
  if (!automaticA900)
    await page.evaluate(() =>
      window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 }),
    )
  const { settings, ram, vram } = await page.evaluate(async () => {
    const { settings } = await window.irodori.getResourceSettings()
    const { ram, vram } = await window.irodori.getResourcePolicy(null)
    return { settings, ram, vram }
  })
  test
    .info()
    .annotations.push({ type: 'a900-policy', description: JSON.stringify({ settings, ram, vram }) })
  if (automaticA900) {
    expect(settings).toEqual(DEFAULT_RESOURCE_SETTINGS)
    expect(ram.mode).toBe('automatic')
    expect(vram).toMatchObject({
      mode: 'automatic',
      basis: 'automatic-unknown-gpu',
      effectiveBytes: RESOURCE_UNKNOWN_GPU_BYTES,
    })
  } else expect(vram.requestedMiB).toBe(6144)
}

export async function a900Frame(page: Page) {
  const main = page.getByTestId('main-preview')
  const memory = await main.evaluate(readHdrMemory)
  const frame = await main.evaluate((element) => {
    const c = element as HTMLCanvasElement
    const d = c.dataset
    const adapter = c.getContext('webgpu')?.getConfiguration()?.device.adapterInfo
    const view = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!.dataset
    return {
      revision: d.presentedSettingsRevision,
      image: [Number(view.imageWidth), Number(view.imageHeight)],
      cacheSlots: JSON.parse(d.frameTimings!).cacheSlots as number,
      sourceCache: d.sourceCache,
      backend: d.backend,
      adapter: adapter && [adapter.vendor, adapter.architecture],
      fallback: adapter?.isFallbackAdapter,
    }
  })
  test
    .info()
    .annotations.push({ type: 'a900-frame', description: JSON.stringify({ ...frame, memory }) })
  assertHdrMemory(memory)
  expect(frame.backend).toBe('webgpu-hdr')
  expect(frame.adapter).toEqual(['apple', expect.stringMatching(/^metal/)])
  expect(frame.fallback).toBe(false)
  expect(frame.cacheSlots).toBeGreaterThan(0)
  if (automaticA900) expect(memory.vramBudgetBytes).toBe(RESOURCE_UNKNOWN_GPU_BYTES)
  return { ...frame, memory }
}

/** Match the ordered gradients, including the point controls on either side of Texture. */
export async function orderedRawMasks(page: Page, photoId: string, roots: number, prepared = true) {
  await page.evaluate(
    ({ photoId, prepared, roots }) =>
      window.irodori.mutateMasks(photoId, 0, {
        operations: Array.from({ length: roots }, (_, i) => {
          const id = crypto.randomUUID()
          return [
            {
              kind: 'create' as const,
              id,
              name: `Layer ${i + 1}`,
              gradient: {
                kind: 'linear' as const,
                start: { x: 0.1 + i * 0.05, y: 0.1 },
                end: { x: 0.8, y: 0.7 },
              },
            },
            {
              kind: 'update' as const,
              id,
              texture: prepared && i === Math.min(1, roots - 1) ? 12 : 0,
              light: { exposureEv: i % 2 ? 0.3 : -0.15 },
              color: { temperature: 8, saturation: 5 },
            },
          ]
        }).flat(),
      }),
    { photoId, prepared, roots },
  )
}

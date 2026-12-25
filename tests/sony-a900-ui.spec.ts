import { createHash, randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { defaultExportOptions } from '../src/shared/export'
import { identityCrop } from '../src/shared/crop'
import { activateButton } from './button.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { openInspectorTool } from './inspector.helpers'
import type { HdrMemoryObservation } from './hdr-memory-policy.helpers'
import { a900Frame, a900Policy, automaticA900, orderedRawMasks } from './sony-a900.helpers'
import {
  acceptedExport,
  completedTask,
  inspectAcceptedJpeg,
} from './professional-editing-acceptance.helpers'
import fixture from '../assets/tests/images/raw/sony-dslr-a900/manifest.json' with { type: 'json' }

// Functional coverage also works in a hidden window. Pointer cadence and
// presentation timings belong to the separate foreground drag suite.
test('A900 native Fit, Texture, WB, Undo, full-size export and restart', async ({
  irodori,
}, info) => {
  test.skip(
    process.platform !== 'darwin' || process.arch !== 'arm64',
    'Apple Silicon camera qualification',
  )
  test.setTimeout(240_000)
  let { page } = irodori
  await a900Policy(page)
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  await importPhotos(
    irodori.app,
    page,
    [`assets/tests/images/raw/sony-dslr-a900/${fixture.filename}`],
    false,
    'renderer',
  )
  const [photo] = await page.evaluate(async () => (await window.irodori.listPhotos()).photos)
  expect(photo.sourceSha256).toBe(fixture.sha256)
  const id = photo.id
  const readings: {
    revision: number
    width: number
    height: number
    graph: string
    memory: HdrMemoryObservation
  }[] = []
  const ready = async (revision: number, width = 6080, height = 4048) => {
    const main = page.getByTestId('main-preview')
    await expect(main).toHaveAttribute('data-presented-settings-revision', String(revision), {
      timeout: 60000,
    })
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    await expect(main).toHaveAttribute('data-quality', 'normal')
    await expect(main).toHaveAttribute('data-backend', 'webgpu-hdr')
    const view = page.getByTestId('preview-viewport')
    await expect(view).toHaveAttribute('data-image-width', String(width))
    await expect(view).toHaveAttribute('data-image-height', String(height))
    const { memory } = await a900Frame(page)
    const graph = page.locator('#histogram svg[role="slider"][data-animating="false"] path[d]')
    await expect(graph).toHaveCount(3)
    const state = await main.evaluate((c) => ({
      key: c.dataset.preparedMaskKey,
      source: c.dataset.presentedSourceIdentity,
    }))
    expect(state.source).toContain(`/${id}/`)
    if (revision > 0) expect(state.key).toBeTruthy()
    const paths = await graph.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d')))
    readings.push({
      revision,
      width,
      height,
      memory,
      graph: createHash('sha256').update(paths.join(';')).digest('hex'),
    })
    return paths
  }
  await ready(0)
  const first = await page.evaluate((id) => window.irodori.getEdits(id), id)
  expect(first.settings.processing).toBe('hdr-v1')
  expect(first.whiteBalanceProfile?.provider).toBe('sony-dslr-a900-white-balance')
  await expect(
    page.evaluate(
      (id) =>
        window.irodori.updateEdits(
          id,
          { whiteBalance: { mode: 'custom', kelvin: 2000, tint: 100 } },
          0,
        ),
      id,
    ),
  ).rejects.toThrow(/2100/)
  if (automaticA900 || process.env.IRODORI_LIVE_ROOTS === '4') await orderedRawMasks(page, id, 4)
  else
    await page.evaluate(
      ({ id, mask }) =>
        window.irodori.mutateMasks(id, 0, {
          operations: [
            {
              kind: 'create',
              id: mask,
              name: 'A900 region',
              gradient: { kind: 'linear', start: { x: 0.1, y: 0.1 }, end: { x: 0.8, y: 0.7 } },
            },
            { kind: 'update', id: mask, texture: 12, light: { exposureEv: 0.3 } },
          ],
        }),
      { id, mask: randomUUID() },
    )
  const original = await ready(1)
  await openInspectorTool(page, 'Color')
  const input = page.getByRole('spinbutton', { name: 'Temperature value' })
  await input.fill('6000')
  await input.press('Enter')
  const edited = await ready(2)
  expect(edited).not.toEqual(original)
  await activateButton(page.getByRole('button', { name: 'Undo', exact: true }), 'renderer')
  expect(await ready(3)).toEqual(original)
  await page.evaluate((id) => window.irodori.updateEdits(id, { exposureEv: 0.5 }, 3), id)
  expect(await ready(4)).not.toEqual(original)
  const stack = await page.getByTestId('main-preview').getAttribute('data-prepared-mask-key')
  const directory = join(irodori.userDataDir, 'a900-export')
  await mkdir(directory)
  await irodori.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, directory)
  const destination = await page.evaluate(() => window.irodori.chooseExportDestination())
  const request = await page.evaluate((id) => window.irodori.prepareExport([id]), id)
  const job = await page.evaluate((data) => window.irodori.startExport(data), {
    preparationId: request.id,
    destinationId: destination!.id,
    action: 'custom' as const,
    options: {
      ...defaultExportOptions,
      output: 'sdr' as const,
      quality: 100,
      metadata: 'none' as const,
    },
  })
  const task = await completedTask(page, job)
  const { files } = acceptedExport(irodori.userDataDir, job)
  expect(task.status, files[0]?.message).toBe('completed')
  expect(files).toHaveLength(1)
  const diagnostics = files[0].diagnostics
  if (automaticA900) {
    expect(diagnostics?.preparedMaskStack?.key).toBe(stack)
    expect(diagnostics?.sourcePreparation).toBe('preview-cache')
    expect(diagnostics?.renderer).toBe('gpu')
    expect(diagnostics?.rendererFallback).toBeUndefined()
    expect(diagnostics?.sourceFallback).toBeUndefined()
  }
  const file = join(directory, files[0].outputName!)
  const exported = await inspectAcceptedJpeg(file, false, 6080, 4048)
  expect(exported.sha256).toBe(files[0].sha256)
  // Compare decoded RGB separately from encoder and container bytes on
  // the camera-only reference build. This run is never a latency sample.
  const rgb = await sharp(file).removeAlpha().raw().toBuffer()
  expect(rgb.length).toBe(6080 * 4048 * 3)
  const decoded = createHash('sha256').update(rgb).digest('hex')
  await page.evaluate(({ id, crop }) => window.irodori.updateEdits(id, { crop }, 4), {
    id,
    crop: { ...identityCrop, width: 6000 / 6080, height: 4000 / 4048 },
  })
  const cropped = await ready(5, 6000, 4000)
  const history = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  ;({ page } = await irodori.restart())
  expect(await page.evaluate((id) => window.irodori.getEditHistory(id), id)).toEqual(history)
  expect(await ready(5, 6000, 4000)).toEqual(cropped)
  info.annotations.push({
    type: 'sony-a900-ui',
    description: JSON.stringify({ readings, exported, decoded, diagnostics }),
  })
})

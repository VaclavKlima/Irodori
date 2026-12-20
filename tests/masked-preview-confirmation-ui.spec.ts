import { test, expect } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { activateButton } from './button.helpers'
import { requireEditorPreviewFeature } from './hdr-test-policy.helpers'
import { navigateInspector } from './inspector.helpers'
import { identityCrop } from '../src/shared/crop'
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import { testUiMode } from '../scripts/test-ui-mode.mjs'
import { createHash } from 'node:crypto'

test('seven masked RAW edits restore the exact eye pair before native refinement and survive a restart', async ({
  irodori,
}, info) => {
  test.setTimeout(150000)
  let { page } = irodori
  await requireEditorPreviewFeature(page, 'presentation-cache')
  const visible = testUiMode() === 'foreground'
  // Match the reported device's managed GPU budget only in the isolated
  // foreground profile. The smaller background case exercises automatic limits.
  if (visible)
    await page.evaluate(() =>
      window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 }),
    )
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  await importPhotos(
    irodori.app,
    page,
    ['tests/fixtures/photos/alpine-lake.jpg', 'tests/fixtures/sony-zv1.ARW'],
    false,
    'renderer',
  )
  const raw = (await page.evaluate(() => window.irodori.listPhotos())).photos.find(
    (p) => p.filename === 'sony-zv1.ARW',
  )!
  const select = async (name: string) =>
    activateButton(page.getByRole('button', { name: `Select ${name}`, exact: true }))
  const settled = async (revision: number) => {
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-presented-settings-revision', String(revision), {
      timeout: 45000,
    })
    await expect(canvas).toHaveAttribute('data-presentation-cache-eligible', 'true')
    await expect(canvas).toHaveAttribute('data-quality', 'normal')
    await expect(canvas).toBeVisible()
  }
  // Sample the central photograph, away from dynamic status and navigation
  // controls. Check the actual compositor, not just a receipt on the canvas.
  const witness = async (id: 'main-preview' | 'edited-view') => {
    const surface = page.getByTestId(id)
    await expect(surface).toBeVisible()
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    )
    const box = (await surface.boundingBox())!
    const owner = await irodori.app.browserWindow(page)
    const bytes = await owner.evaluate(async (window, box) => {
      const image = await window.capturePage(
        {
          x: Math.round(box.x + box.width / 2) - 90,
          y: Math.round(box.y + box.height / 2) - 60,
          width: 180,
          height: 120,
        },
        { stayHidden: true },
      )
      return image.toBitmap().toString('base64')
    }, box)
    expect(await surface.isVisible()).toBe(true)
    expect(bytes.length).toBeGreaterThan(0)
    return createHash('sha256').update(bytes).digest('hex')
  }
  await select('alpine-lake.jpg')
  const ids = Array.from({ length: 7 }, () => crypto.randomUUID())
  await page.evaluate(
    async ({ photoId, ids, crop, visible }) => {
      await window.irodori.updateEdits(
        photoId,
        {
          crop,
          ...(visible
            ? {
                noiseReduction: { luminance: 8, chroma: 51 },
                detailSharpening: { amount: 32, radius: 1.2, threshold: 46 },
              }
            : {}),
        },
        0,
      )
      await window.irodori.mutateMasks(photoId, 1, {
        operations: ids.flatMap((id, i) => [
          {
            kind: 'create' as const,
            id,
            name: `Layer ${i + 1}`,
          },
          {
            kind: 'stroke' as const,
            id,
            stroke: {
              mode: 'add' as const,
              radius: 0.14,
              feather: 0.7,
              points: [
                { x: 0.08 + i * 0.095, y: 0.15 },
                { x: 0.72, y: 0.74 },
              ],
            },
          },
          {
            kind: 'update' as const,
            id,
            light: { exposureEv: i === 3 ? 0.8 : 0.05 },
            texture: i === 2 ? 20 : i === 5 ? 7 : 0,
            ...(i >= 2 ? { edge: { featherPx: 9 + i } } : {}),
          },
        ]),
      })
    },
    {
      photoId: raw.id,
      ids,
      visible,
      crop: { ...identityCrop, width: visible ? 0.85 : 0.35, height: visible ? 1 : 0.35 },
    },
  )
  await select(raw.filename)
  await settled(2)
  await navigateInspector(page, 'Masks')
  const overlay = page.getByRole('checkbox', { name: 'Show overlay', exact: true })
  if (await overlay.isChecked()) await overlay.uncheck()
  await activateButton(page.locator(`[data-mask-id="${ids[3]}"] [data-mask-select]`))
  const directory = join(irodori.userDataDir, 'folder-library-v1/cache/previews/edited-views')
  await expect
    .poll(
      async () =>
        (await readdir(directory).catch(() => [])).filter((f) => f.startsWith(raw.id)).length,
      {
        timeout: 10000,
      },
    )
    .toBeGreaterThan(0)
  const initial = await page.getByTestId('main-preview').getAttribute('data-masked-texture-key')
  expect(initial).toMatch(/^[a-f0-9]{64}$/)
  const enabledPixels = visible ? await witness('main-preview') : undefined
  const eye = (enabled: boolean) =>
    page.getByRole('button', { name: `${enabled ? 'Enable' : 'Disable'} Layer 4`, exact: true })
  if (visible) {
    const outcome = () =>
      page.evaluate((id) => {
        const last = performance.getEntriesByName('irodori.preview.lookahead').at(-1) as
          PerformanceMeasure | undefined
        return last?.detail?.maskId === id ? last.detail.result : null
      }, ids[3])
    await expect.poll(outcome, { timeout: 30000 }).toBe('prepared')
    expect(
      await page.evaluate((id) => window.irodori.getEdits(id).then((e) => e.revision), raw.id),
    ).toBe(2)
  }
  await activateButton(eye(false))
  if (visible) await expect(page.getByTestId('edited-view')).toHaveAttribute('data-revision', '3')
  await settled(3)
  const disabledPixels = visible ? await witness('main-preview') : undefined
  if (visible) expect(disabledPixels).not.toBe(enabledPixels)
  const other = await page.getByTestId('main-preview').getAttribute('data-masked-texture-key')
  expect(other).not.toBe(initial)
  const observations = []
  const finalRevision = 24
  for (let revision = 4; revision <= finalRevision; revision++) {
    const button = eye(revision % 2 === 0)
    await expect(button).toBeEnabled()
    const sample = await button.evaluate(async (element, revision) => {
      const start = performance.now()
      let savedMs = 0
      const stop = window.irodori.onLibraryEvent((event) => {
        if (event.editsChanged?.revision === revision) savedMs = performance.now() - start
      })
      ;(element as HTMLButtonElement).click()
      for (;;) {
        await new Promise(requestAnimationFrame)
        const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')!
        const native = document.querySelector<HTMLElement>('[data-testid="main-preview"]')!
        if (
          quick.dataset.revision === String(revision) &&
          getComputedStyle(quick).visibility === 'visible'
        ) {
          stop()
          return {
            revision,
            source: quick.dataset.cache,
            photo: quick.dataset.photoId,
            elapsedMs: performance.now() - start,
            savedMs,
            fenceMs: Number(quick.dataset.fencedAt) - start,
            frameReady: native.dataset.presentedSettingsRevision === String(revision),
          }
        }
        if (
          native.dataset.presentedSettingsRevision === String(revision) ||
          performance.now() - start > 12000
        )
          throw new Error(
            `Missing early revision ${revision}; last: ${JSON.stringify(quick.dataset)}; native: ${native.dataset.presentedSettingsRevision}`,
          )
      }
    }, revision)
    expect(sample, JSON.stringify(sample)).toMatchObject({
      photo: raw.id,
      source: 'gpu',
      frameReady: false,
    })
    observations.push(sample)
    if (visible && revision <= 5)
      expect(await witness('edited-view')).toBe(revision === 4 ? enabledPixels : disabledPixels)
    // Reverse repeatedly without waiting for native detail, as in actual A/B use.
    if (revision > 6 && revision !== finalRevision) continue
    await settled(revision)
    expect(await page.getByTestId('main-preview').getAttribute('data-masked-texture-key')).toBe(
      revision % 2 === 0 ? initial : other,
    )
  }
  info.annotations.push({
    type: 'mask-eye-ms',
    description: JSON.stringify(observations.map((s) => [s.savedMs, s.fenceMs, s.elapsedMs])),
  })
  await info.attach('mask-eye-observations', {
    body: JSON.stringify(observations),
    contentType: 'application/json',
  })
  await select('alpine-lake.jpg')
  await expect(page.getByTestId('main-preview')).toHaveAttribute('aria-label', 'alpine-lake.jpg')
  await expect(page.getByTestId('edited-view')).toBeHidden()
  await expect(page.getByTestId('main-preview')).toBeVisible()
  const revisit = () =>
    page
      .getByRole('button', { name: `Select ${raw.filename}`, exact: true })
      .evaluate(async (button, id) => {
        const start = performance.now()
        ;(button as HTMLButtonElement).click()
        while (performance.now() - start < 10000) {
          await new Promise(requestAnimationFrame)
          const surface = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
          if (surface?.dataset.photoId === id && getComputedStyle(surface).visibility === 'visible')
            return {
              source: surface.dataset.cache,
              revision: surface.dataset.revision,
              ms: performance.now() - start,
            }
        }
        return null
      }, raw.id)
  const switches = []
  for (let trial = 0; trial < (visible ? 20 : 2); trial++) {
    if (trial > 0) {
      await select('alpine-lake.jpg')
      await expect(page.getByTestId('main-preview')).toHaveAttribute(
        'aria-label',
        'alpine-lake.jpg',
      )
      await expect(page.getByTestId('main-preview')).toBeVisible()
    }
    const warm = await revisit()
    expect(warm).toMatchObject({ source: 'gpu', revision: String(finalRevision) })
    switches.push(warm!.ms)
  }
  info.annotations.push({ type: 'masked-switch-ms', description: JSON.stringify(switches) })
  await settled(finalRevision)
  await select('alpine-lake.jpg')
  await expect(page.getByTestId('main-preview')).toHaveAttribute('aria-label', 'alpine-lake.jpg')
  page = (await irodori.restart()).page
  await select(raw.filename)
  await expect(page.getByTestId('edited-view')).toHaveAttribute('data-cache', 'disk', {
    timeout: 15000,
  })
  await settled(finalRevision)
  const history = await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)
  expect(history.settings).toEqual(history.snapshots[2].settings)
  expect(history.snapshots).toHaveLength(finalRevision + 1)
})

/** Exercise the ordinary platform policy and real GPU; no fabricated confirmation or pixels. */
for (const cacheChecks of [false, true]) {
  test(`saved RAW compound masks ${cacheChecks ? 'reuse the exact-frame cache' : 'publish a confirmed frame on activation, global edit, navigation and restart'}`, async ({
    irodori,
  }) => {
    test.setTimeout(120000)
    let { page } = irodori
    if (cacheChecks) await requireEditorPreviewFeature(page, 'presentation-cache')
    await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
    await importPhotos(
      irodori.app,
      page,
      ['tests/fixtures/photos/alpine-lake.jpg', 'tests/fixtures/sony-zv1.ARW'],
      false,
      'renderer',
    )
    const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos,
      raw = photos.find((photo) => photo.filename === 'sony-zv1.ARW')!,
      raster = photos.find((photo) => photo.filename === 'alpine-lake.jpg')!,
      maskId = crypto.randomUUID(),
      componentId = crypto.randomUUID()
    await activateButton(page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }))
    await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready', {
      timeout: 60000,
    })
    // Author while another photo is active, so the masked RAW must load from saved edits.
    await page.evaluate(
      ({ id, maskId, componentId }) =>
        window.irodori.mutateMasks(id, 0, {
          operations: [
            {
              kind: 'create',
              id: maskId,
              name: 'Saved protected gradient',
              gradient: {
                kind: 'linear',
                start: { x: 0.15, y: 0.2 },
                end: { x: 0.85, y: 0.8 },
              },
            },
            {
              kind: 'component-add',
              id: maskId,
              componentId,
              name: 'Editable protection',
              operator: 'subtract',
              gradient: {
                kind: 'radial',
                center: { x: 0.5, y: 0.5 },
                radiusX: 0.2,
                radiusY: 0.25,
                rotation: 20,
                feather: 45,
              },
            },
            { kind: 'component-update', id: maskId, componentId, edge: { featherPx: 3 } },
            {
              kind: 'update',
              id: maskId,
              light: { exposureEv: 0.65 },
              color: { temperature: 10, saturation: 7 },
            },
          ],
        }),
      { id: raw.id, maskId, componentId },
    )
    const settled = async (revision: number, sourceUploads?: number) => {
      const canvas = page.getByTestId('main-preview')
      await expect(canvas).toHaveAttribute('aria-label', raw.filename)
      await expect(canvas).toHaveAttribute('data-backend', 'webgpu-hdr', { timeout: 60000 })
      if (sourceUploads !== undefined)
        await expect(canvas).toHaveAttribute('data-source-uploads', String(sourceUploads), {
          timeout: 60000,
        })
      await expect(canvas).toHaveAttribute('data-frame-geometry-revision', String(revision), {
        timeout: 30000,
      })
      await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 15000 })
      await expect(canvas).toHaveAttribute('data-quality', 'normal', { timeout: 15000 })
      await expect(canvas).toHaveAttribute('data-presented-policy', 'reference')
      await expect(canvas).toHaveAttribute('data-presented-settings-revision', String(revision))
      await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
      await expect
        .poll(
          () =>
            canvas.evaluate(
              (element) =>
                Boolean(element.dataset.requestedSerial) &&
                element.dataset.completedEditSerial === element.dataset.requestedSerial,
            ),
          { timeout: 15000 },
        )
        .toBe(true)
      await expect(canvas).toBeVisible()
      await expect(page.getByTestId('preview-gpu-error')).toHaveCount(0)
      await expect(page.getByTestId('mask-edge-pending')).toHaveCount(0)
    }
    await activateButton(page.getByRole('button', { name: 'Select sony-zv1.ARW', exact: true }))
    await settled(1)
    const exposure = page.getByRole('spinbutton', { name: 'Exposure value', exact: true })
    await exposure.fill('0.5')
    await exposure.press('Enter')
    await expect
      .poll(() => page.evaluate((id) => window.irodori.getEdits(id), raw.id))
      .toMatchObject({ revision: 2 })
    await settled(2)
    const saved = await page.evaluate((id) => window.irodori.getEdits(id), raw.id)
    expect(saved.settings.maskStack).toHaveLength(1)
    expect(saved.settings.maskStack[0].operands?.[0].id).toBe(componentId)
    await activateButton(
      page.getByRole('button', { name: `Select ${raster.filename}`, exact: true }),
    )
    await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready')
    await activateButton(page.getByRole('button', { name: 'Select sony-zv1.ARW', exact: true }))
    await settled(2, cacheChecks ? 0 : undefined)
    if (cacheChecks)
      await expect(page.getByTestId('main-preview')).toHaveAttribute('data-source-cache', 'hit')
    const restarted = await irodori.restart()
    page = restarted.page
    await settled(2)
    expect((await page.evaluate((id) => window.irodori.getEdits(id), raw.id)).settings).toEqual(
      saved.settings,
    )
    if (cacheChecks) {
      // Point-only masks retain the working source across eye changes. A
      // preloaded alternate must never stand in for the live native revision.
      await navigateInspector(page, 'Masks')
      const source = await page.getByTestId('main-preview').getAttribute('data-src')
      for (const [action, revision] of [
        ['Disable', 3],
        ['Enable', 4],
      ] as const) {
        await activateButton(
          page.getByRole('button', { name: `${action} Saved protected gradient`, exact: true }),
        )
        await settled(revision, 1)
        await expect(page.getByTestId('edited-view')).toBeHidden()
        await expect(page.getByTestId('main-preview')).toHaveAttribute('data-src', source!)
      }
      expect((await page.evaluate((id) => window.irodori.getEdits(id), raw.id)).settings).toEqual(
        saved.settings,
      )
    }
  })
}

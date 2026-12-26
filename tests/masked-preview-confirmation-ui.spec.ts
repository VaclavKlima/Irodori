import type { ElectronApplication, TestInfo } from '@playwright/test'
import { test, expect, type DesktopSession } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { activateButton } from './button.helpers'
import { requireEditorPreviewFeature } from './hdr-test-policy.helpers'
import { navigateInspector } from './inspector.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { identityCrop } from '../src/shared/crop'
import { PREVIEW_ASSET_VERSION } from '../src/shared/preview-frame'
import { join } from 'node:path'
import { open, readdir, readFile, stat, unlink } from 'node:fs/promises'
import { testUiMode } from '../scripts/test-ui-mode.mjs'
import { createHash } from 'node:crypto'
import { foregroundTest } from './foreground'
import { measureDepthControl } from './masked-controls.helpers'
import { photoVisibility, workingSet } from './photo-feedback.helpers'
import { interruptSavedFit, rapidRaw } from './rapid-raw.helpers'
import { rawTimeline } from './raw-timeline.helpers'
import { selectColdFit } from './fit-paint.helpers'
import { checkCachedGeometry } from './fit-geometry.helpers'
import { earlyEdit, holdNative } from './early-edit.helpers'
import { provisionalEdit, type ProvisionalScenario } from './provisional-raw.helpers'

test(
  'live Depth Blur focus and radius on the saved eight-mask RAW',
  foregroundTest('Measure trusted controls through the displayed depth Photo, not the map.'),
  async ({ irodori }, info) => {
    test.setTimeout(210000)
    const { page, app } = irodori
    await setEditorContentSize(app, page, 1440, 900)
    const { raw, saved } = await prepareEightMasks(irodori, true)
    await page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }).click()
    const main = page.getByTestId('main-preview')
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    await expect(main).toHaveAttribute('data-presented-settings-revision', String(saved.revision), {
      timeout: 60000,
    })
    // A downstream change must reuse the same already blurred linear file,
    // not merely regenerate equal pixels. The mask rendition must change.
    const parent = async () => {
      const cache = join(
        irodori.userDataDir,
        'folder-library-v1/cache/previews',
        PREVIEW_ASSET_VERSION,
      )
      const parents = []
      for (const name of (await readdir(cache)).filter((n) => n.startsWith(raw.id))) {
        const path = join(cache, name)
        const entry = JSON.parse(await readFile(join(path, 'entry.json'), 'utf8'))
        if (!entry.linear || entry.crop || entry.detailSource) continue
        const { ino, mtimeMs } = await stat(join(path, 'linear.f32'))
        parents.push({ ino, mtimeMs, hash: entry.linear.sha256 })
      }
      expect(parents).toHaveLength(1)
      return parents[0]
    }
    const source = await parent()
    const original = await main.getAttribute('data-masked-texture-key')
    const warm = await page.evaluate(
      async ({ photoId, revision }) => {
        const started = performance.now()
        const next = await window.irodori.updateEdits(photoId, { exposureEv: 0.1 }, revision)
        let fitMs: number | undefined
        while (performance.now() - started < 60000) {
          await new Promise(requestAnimationFrame)
          const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
          if (
            quick?.dataset.revision === String(next.revision) &&
            getComputedStyle(quick).visibility === 'visible'
          )
            fitMs ??= performance.now() - started
          const c = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
          if (
            c?.dataset.presentedSettingsRevision === String(next.revision) &&
            c.dataset.editing === 'ready' &&
            c.dataset.quality === 'normal' &&
            getComputedStyle(c).visibility === 'visible'
          )
            return { fitMs, nativeMs: performance.now() - started }
        }
        throw new Error('No downstream native result on the saved blur.')
      },
      { photoId: raw.id, revision: saved.revision },
    )
    expect(await parent()).toEqual(source)
    await expect(main).not.toHaveAttribute('data-masked-texture-key', original!)
    info.annotations.push({ type: 'depth-parent', description: JSON.stringify(warm) })
    await page.evaluate(({ photoId, revision }) => window.irodori.undoEdit(photoId, revision), {
      photoId: raw.id,
      revision: saved.revision + 1,
    })
    await expect(main).toHaveAttribute(
      'data-presented-settings-revision',
      String(saved.revision + 2),
      { timeout: 60000 },
    )
    await expect(main).toHaveAttribute('data-masked-texture-key', original!)
    expect(await parent()).toEqual(source)
    await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
    const panel = page.getByRole('region', { name: 'Depth Blur' })
    await activateButton(panel.getByRole('button', { name: 'Edit depth map' }))
    const surface = page.getByTestId('depth-surface')
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
    await activateButton(panel.getByRole('button', { name: 'Photo', exact: true }))
    await expect(surface).toHaveAttribute('data-depth-view', 'photo', { timeout: 60000 })
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
    for (const name of ['Far focus boundary', 'Background blur']) {
      const result = await measureDepthControl(
        irodori,
        panel.getByRole('slider', { name, exact: true }),
        name.startsWith('Far'),
        raw.id,
      )
      info.annotations.push({ type: 'depth-control', description: JSON.stringify(result) })
    }
  },
)

test('Depth Photo projects the saved linear source and never publishes draft pixels as native', async ({
  irodori,
}) => {
  test.setTimeout(150000)
  const { app, page } = irodori
  await setEditorContentSize(app, page, 1440, 900)
  const { raw, saved } = await prepareEightMasks(irodori, true)
  await activateButton(page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }))
  const main = page.getByTestId('main-preview')
  await expect(main).toHaveAttribute('data-presented-settings-revision', String(saved.revision), {
    timeout: 60000,
  })
  const panel = page.getByRole('region', { name: 'Depth Blur' })
  await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
  await activateButton(panel.getByRole('button', { name: 'Edit depth map' }))
  const surface = page.getByTestId('depth-surface')
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await activateButton(panel.getByRole('button', { name: 'Photo', exact: true }))
  await expect(surface).toHaveAttribute('data-depth-view', 'photo', { timeout: 60000 })
  await expect
    .poll(() => surface.evaluate((c) => c.dataset.photoDraftError || c.dataset.photoDraftReady), {
      timeout: 30000,
    })
    .toBe('true')
  const preview = surface.locator('canvas[data-depth-draft]')
  const native = await app.browserWindow(page)
  const witness = async () => {
    const box = (await main.boundingBox())!
    const input = await native.evaluate(async (win, box) => {
      const pixels = await win.capturePage({
        x: Math.round(box.x + box.width / 2) - 90,
        y: Math.round(box.y + box.height / 2) - 60,
        width: 180,
        height: 120,
      })
      return pixels.resize({ width: 90, height: 60 }).toBitmap().toString('base64')
    }, box)
    const data = Buffer.from(input, 'base64')
    expect(data.length).toBeGreaterThan(0)
    return data
  }
  const initial = await main.getAttribute('data-preview-request-id')
  const slider = panel.getByRole('slider', { name: 'Background blur', exact: true })
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  const at = (t: number) => page.mouse.move(box.x + box.width * t, box.y + box.height / 2)
  await at(0.5)
  await page.mouse.down()
  let final: Buffer
  try {
    await at(0.8)
    await expect(preview).toBeVisible()
    // Pointer-down can already have drawn the midpoint. Require the new
    // submitted controls before fencing and inspecting their actual pixels.
    await expect
      .poll(() =>
        preview.evaluate((c) => JSON.parse(JSON.parse(c.dataset.depthDraft!).recipe).background),
      )
      .toBe(Number(await slider.inputValue()))
    const first = await preview.evaluate(async (c) => {
      await (c as HTMLCanvasElement)
        .getContext('webgpu')!
        .getConfiguration()!
        .device.queue.onSubmittedWorkDone()
      return JSON.parse(c.dataset.depthDraft!)
    })
    expect(first.photoId).toBe(raw.id)
    expect(JSON.parse(first.recipe).background).toBe(Number(await slider.inputValue()))
    const strong = await witness()
    await at(0.25)
    await expect
      .poll(() => preview.evaluate((c) => JSON.parse(c.dataset.depthDraft!).serial))
      .toBeGreaterThan(first.serial)
    await preview.evaluate(async (c) => {
      await (c as HTMLCanvasElement)
        .getContext('webgpu')!
        .getConfiguration()!
        .device.queue.onSubmittedWorkDone()
      await new Promise(requestAnimationFrame)
    })
    final = await witness()
    expect(final.equals(strong)).toBe(false)
    await expect(main).toHaveAttribute('data-preview-request-id', initial!)
  } finally {
    await page.mouse.up()
  }
  await expect(main).not.toHaveAttribute('data-preview-request-id', initial!, { timeout: 30000 })
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
  await expect(preview).toHaveCount(0)
  await expect(main).toHaveAttribute('data-quality', 'normal')
  const normal = await witness()
  expect(normal).toHaveLength(final.length)
  const error =
    normal.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : Math.abs(v - final[i])), 0) /
    (normal.length * 0.75)
  test.info().annotations.push({ type: 'depth-photo-error', description: String(error) })
  expect(error).toBeLessThan(8)
  expect(await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)).toEqual(saved)
})

for (const scenario of ['held', 'ordinary', 'cancel', 'temperature'] as const)
  test(
    `early RAW adjustment on an eight-mask Fit: ${scenario}`,
    foregroundTest('Time a trusted control and the first matching painted edit before native.'),
    async ({ irodori }, info) => {
      test.setTimeout(120000)
      const { raw, revision } = await prepareEightMasks(irodori, scenario === 'temperature')
      await earlyEdit(irodori, raw, revision, scenario, info)
    },
  )

test.describe('provisional RAW', () => {
  test.skip(process.platform !== 'darwin', 'The live linear Fit is a Mac capability.')
  for (const change of ['stable', 'width', 'Retina', 'generation'] as const)
    test(
      `saved RAW hit before editable dispatch: ${change}`,
      foregroundTest('Change a fenced cache hit during its browsing dwell with native held.'),
      async ({ irodori }, info) => {
        test.setTimeout(90000)
        await setEditorContentSize(irodori.app, irodori.page, 1440, 900)
        const { raw, saved } = await prepareEightMasks(irodori, false)
        await checkCachedGeometry(irodori, info, raw, saved, change)
      },
    )
  for (const action of ['cancel', 'held'] as const) {
    test(
      `inactive mask Exposure ${action}`,
      foregroundTest('Commit or escape a real RAW change with saved non-neutral globals.'),
      async ({ irodori }, info) => {
        test.setTimeout(120000)
        const { raw, saved } = await prepareEightMasks(irodori, false)
        const revision = await irodori.page.evaluate(
          async ({ id, revision, roots }) => {
            await window.irodori.mutateMasks(id, revision, {
              operations: roots.map((id) => ({ kind: 'update', id, enabled: false })),
            })
            const current = await window.irodori.updateEdits(
              id,
              { exposureEv: 1, whiteBalance: { mode: 'custom', kelvin: 4800, tint: -5 } },
              revision + 1,
            )
            return current.revision
          },
          {
            id: raw.id,
            revision: saved.revision,
            roots: saved.settings.maskStack.map((m) => m.id),
          },
        )
        await earlyEdit(irodori, raw, String(revision), action, info)
      },
    )
  }
  const scenarios: ProvisionalScenario[] = [
    { preparation: 'cold', duration: 0 },
    { preparation: 'cold', duration: 50 },
    { preparation: 'cold', duration: 100 },
    { preparation: 'cold', duration: 250 },
    { preparation: 'cold', duration: 3000 },
    { preparation: 'cold', duration: 50, cancel: true },
    { preparation: 'cold', duration: 0, order: 'ack-first' },
    { preparation: 'cold', duration: 0, order: 'paint-first' },
    { preparation: 'cold', duration: 100, temperature: true },
  ]
  for (const preparation of ['automatic', 'disk', 'gpu', 'late'] as const)
    for (const temperature of [false, true])
      scenarios.push({ preparation, duration: 100, temperature })
  for (const interrupt of ['resize', 'switch', 'external', 'device-loss'] as const)
    scenarios.push({ preparation: 'cold', duration: 0, order: 'ack-first', interrupt })
  for (const temperature of [false, true]) {
    scenarios.push({
      preparation: 'cold',
      duration: 0,
      order: 'ack-first',
      hold: 'policy',
      temperature,
    })
    for (const hold of ['A-B-A', 'A-B-C'] as const)
      for (const order of ['ack-first', 'paint-first'] as const)
        scenarios.push({ preparation: 'cold', duration: 0, order, hold, temperature })
  }
  scenarios.push({ preparation: 'cold', duration: 0, hold: 'A-B-A', cancel: true })
  for (const preparation of ['cold', 'automatic', 'disk', 'gpu'] as const) {
    scenarios.push({ preparation, duration: 100, ungated: true })
    if (preparation !== 'cold') scenarios.push({ preparation, duration: 100, intent: 'pointer' })
  }
  for (const intent of ['hover', 'focus', 'keyboard'] as const)
    scenarios.push({ preparation: 'automatic', duration: 100, intent })
  for (const scenario of scenarios) {
    const { preparation, duration, temperature, order, cancel, interrupt, hold, intent, ungated } =
      scenario
    const label = `${preparation} ${temperature ? 'WB' : 'Exposure'} ${duration ? `${duration}ms` : 'click'} ${interrupt ?? order ?? (cancel ? 'cancel' : 'release')}`
    const probe = hold ?? intent ?? (ungated ? 'ungated' : undefined)
    test(
      probe ? `control ${probe} ${label}` : label,
      foregroundTest('Observe a trusted pointer release on a real cached or cold edited RAW.'),
      async ({ irodori }, info) => {
        test.setTimeout(120000)
        await setEditorContentSize(irodori.app, irodori.page, 1440, 900)
        const { raw, saved } = await prepareEightMasks(irodori, false)
        await provisionalEdit(irodori, raw, saved.revision, scenario, info)
      },
    )
  }
})

test('cold Fit shows the saved eight-mask RAW before native detail without caching the draft', async ({
  irodori,
}) => {
  await checkColdFit(irodori, false)
})

test('cold Fit includes saved Depth Blur before Detail, off-center crop and eight masks', async ({
  irodori,
}) => {
  await checkColdFit(irodori, true)
})

test.describe(() => {
  test.use({ hdrDisplay: true })
  test(
    'pending RAW Fit follows resize, late Retina and profile reversals without another native request',
    foregroundTest(
      'Resize a real window and delay both display notification and native replacement.',
    ),
    async ({ irodori }, info) => {
      test.setTimeout(90000)
      const { raw, revision } = await prepareEightMasks(irodori, false)
      const { page, app } = await irodori.restart(true)
      const main = page.getByTestId('main-preview')
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      await setEditorContentSize(app, page, 1440, 900)
      const gate = await holdNative(app, raw.id)
      try {
        const { serial } = await selectColdFit(
          page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }),
          raw.id,
          revision,
        )
        const token = await main.getAttribute('data-preview-request-id')
        let last = serial
        const rows = []
        for (const [width, scale, change] of [
          [1512, 2, false],
          [1512, 1, false],
          [1440, 1.25, true],
          [1512, 2, true],
        ] as const) {
          const start = await page.evaluate(() => performance.now())
          await page.evaluate(
            async ({ scale, change }) => {
              Object.defineProperty(window, 'devicePixelRatio', {
                configurable: true,
                value: scale,
              })
              window.dispatchEvent(new Event('resize'))
              if (change) {
                const api = window.irodori
                const target = await api.getDisplayState()
                await api.reportDisplayCapabilities({
                  ...target.capabilities!,
                  p3: !target.capabilities!.p3,
                })
              }
            },
            { scale, change },
          )
          if (change) await setEditorContentSize(app, page, 1300, 810)
          await setEditorContentSize(app, page, width, 900)
          const result = await page.evaluate(
            async ({ start, id, revision, last }) => {
              const display = await window.irodori.getDisplayState()
              const viewport = document.querySelector<HTMLElement>(
                '[data-testid="preview-viewport"]',
              )!
              const valid = (c: HTMLCanvasElement) =>
                c.isConnected &&
                c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
                c.dataset.photoId === id &&
                c.dataset.revision === revision &&
                !!c.dataset.fencedAt &&
                c.dataset.fencedAt !== last &&
                c.dataset.targetGeneration === String(display.generation) &&
                c.width === Math.round(viewport.clientWidth * devicePixelRatio) &&
                c.height === Math.round(viewport.clientHeight * devicePixelRatio) &&
                c.getContext('webgpu')?.getConfiguration()?.colorSpace === display.colorSpace &&
                document.querySelectorAll('[data-preview-samples="65536"] svg path[d]').length === 3
              while (performance.now() - start < 2500) {
                await new Promise(requestAnimationFrame)
                const c = document.querySelector<HTMLCanvasElement>('[data-testid="edited-view"]')
                if (!c || !valid(c)) continue
                const serial = c.dataset.fencedAt!
                await new Promise(requestAnimationFrame)
                if (valid(c) && serial === c.dataset.fencedAt)
                  return {
                    ms: performance.now() - start,
                    serial,
                    profile: display.colorSpace,
                    generation: display.generation,
                  }
              }
              return null
            },
            { start, id: raw.id, revision, last },
          )
          rows.push({ width, scale, change, result })
          if (result) last = result.serial
          await expect(main).toBeHidden()
        }
        const requests = await gate.evaluate((g) => g.read())
        info.annotations.push({
          type: 'fit-geometry',
          description: JSON.stringify({ rows, requests: requests.length }),
        })
        expect(requests).toEqual([token])
        expect(rows.every((x) => !!x.result)).toBe(true)
        await page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }).click()
        await gate.evaluate((g) => g.release())
        await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
        await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
        await expect(page.getByTestId('edited-view')).toBeHidden()
      } finally {
        await page.evaluate(() => Reflect.deleteProperty(window, 'devicePixelRatio'))
        await gate.evaluate((g) => g.release())
        await gate.dispose()
      }
    },
  )
  test(
    'a profile transition replaces the edited Fit and histogram while the original native reply is held',
    foregroundTest('Exercise a real WebGPU Fit with an independently delayed native handoff.'),
    async ({ irodori }, info) => {
      test.setTimeout(90000)
      const { raw, revision } = await prepareEightMasks(irodori, false)
      const { page, app } = await irodori.restart(true)
      const main = page.getByTestId('main-preview')
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      const gate = await app.evaluateHandle(({ ipcMain }, id) => {
        type Handler = (...args: unknown[]) => Promise<unknown>
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
          ._invokeHandlers
        const original = handlers.get('preview:hdr')!
        const requests: string[] = []
        let release!: () => void
        const wait = new Promise<void>((r) => {
          release = r
        })
        handlers.set('preview:hdr', async (...args) => {
          if (args[1] !== id) return original(...args)
          requests.push(String(args[2]))
          const result = await original(...args)
          await wait
          return result
        })
        return {
          requests: () => requests,
          release: () => {
            release()
            handlers.set('preview:hdr', original)
          },
        }
      }, raw.id)
      try {
        await activateButton(
          page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }),
        )
        const quick = page.getByTestId('edited-view')
        await expect(quick).toBeVisible({ timeout: 15000 })
        await expect(quick).toHaveAttribute('data-revision', revision)
        const token = await main.getAttribute('data-preview-request-id')
        const result = await page.evaluate(
          async ({ id, revision }) => {
            const api = window.irodori
            const before = await api.getDisplayState()
            const from = performance.now()
            const target = await api.reportDisplayCapabilities({
              ...before.capabilities!,
              p3: !before.capabilities!.p3,
            })
            const start = performance.now()
            let blank = 0,
              stale = 0,
              previous = start
            const next = () => new Promise(requestAnimationFrame)
            const visible = (c: HTMLElement | null) =>
              c?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
            for (;;) {
              await next()
              const c = document.querySelector<HTMLCanvasElement>('[data-testid="edited-view"]')
              const now = performance.now()
              if (!visible(c)) blank += now - previous
              else if (c) {
                const d = c.dataset
                if (d.photoId !== id || d.revision !== revision) stale++
                if (d.targetGeneration === String(target.generation)) {
                  const config = c.getContext('webgpu')?.getConfiguration()
                  await config?.device.queue.onSubmittedWorkDone()
                  await next()
                  if (
                    visible(c) &&
                    d.targetGeneration === String(target.generation) &&
                    document.querySelectorAll('[data-preview-samples="65536"] svg path[d]')
                      .length === 3
                  )
                    return {
                      before: before.colorSpace,
                      after: target.colorSpace,
                      actual: config?.colorSpace,
                      generation: target.generation,
                      blank,
                      stale,
                      elapsed: performance.now() - from,
                      cache: d.cache,
                    }
                } else if (now - start > 50) stale++
              }
              if (now - start > 2000)
                return {
                  before: before.colorSpace,
                  after: target.colorSpace,
                  actual: null,
                  generation: target.generation,
                  blank,
                  stale,
                  elapsed: null,
                }
              previous = now
            }
          },
          { id: raw.id, revision },
        )
        const requests = await gate.evaluate((g) => g.requests())
        info.annotations.push({
          type: 'fit-transition',
          description: JSON.stringify({ ...result, requests: requests.length }),
        })
        expect(requests).toEqual([token])
        expect(result.after).not.toBe(result.before)
        expect(result.actual).toBe(result.after)
        expect(result.stale).toBe(0)
        expect(result.blank).toBeLessThan(1000)
        await expect(main).toBeHidden()
        await gate.evaluate((g) => g.release())
        await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
        await expect(main).toHaveAttribute('data-preview-request-id', token!)
        await expect(main).toHaveAttribute('data-presented-settings-revision', revision)
        await expect(main).toHaveAttribute('data-target-generation', String(result.generation))
      } finally {
        await gate.evaluate((g) => g.release())
        await gate.dispose()
      }
    },
  )
})

test.describe(() => {
  // Like the other HDR presentation tests, use the actual monitor rather
  // than Playwright's forced sRGB profile when requesting extended output.
  test.use({ hdrDisplay: true })
  test('six edited RAWs reuse Fit when navigating before native detail, including after restart', async ({
    irodori,
  }, info) => {
    await checkNavigation(irodori, info)
  })
  test(
    'rapid edited RAW cold, preseeded, warm and predicted reversals',
    foregroundTest('Observe visible, revision-matched frames at real 100–300 ms dwell.'),
    async ({ irodori }, info) => checkNavigation(irodori, info, true),
  )
  test(
    'automatic edited RAW coverage after saving six recipes without selecting them',
    foregroundTest('Compare idle generation with never-prepared real 100–300 ms dwell.'),
    async ({ irodori }, info) => checkNavigation(irodori, info, true, true),
  )
  for (const delay of [600, 1100, 12000]) {
    test(
      `saved Fit foreground selection ${delay}ms after six RAW edits`,
      foregroundTest('Trace the real worker handoff before, during and after idle processing.'),
      async ({ irodori }, info) => {
        test.skip(process.platform !== 'darwin', 'Saved Fit generation is enabled on Mac only.')
        await checkNavigation(irodori, info, true, true, delay)
      },
    )
  }
})

async function checkNavigation(
  irodori: DesktopSession,
  info: TestInfo,
  rapid = false,
  automatic = false,
  interrupt?: number,
) {
  test.setTimeout(180000)
  let { page } = irodori
  if (automatic) await setEditorContentSize(irodori.app, page, 1440, 900)
  await requireEditorPreviewFeature(page, 'presentation-cache')
  await page.evaluate(async (rapid) => {
    await window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 })
    await window.irodori.setPreviewPreference(rapid ? 'sdr' : 'hdr')
  }, rapid)
  const root = 'assets/tests/images/raw/sony-zv-1a'
  const inputs = [
    'fog-dogs/originals/DSC03280.ARW',
    'forest-bracket/originals/DSC03277.ARW',
    'forest-bracket/originals/DSC03278.ARW',
    'forest-bracket/originals/DSC03279.ARW',
    'carpet-high-iso/originals/DSC03483.ARW',
    'carpet-high-iso/originals/DSC03489.ARW',
  ]
  const raster = 'alpine-lake.jpg'
  await importPhotos(
    irodori.app,
    page,
    [`tests/fixtures/photos/${raster}`, ...inputs.map((p) => join(root, p))],
    false,
    'renderer',
    60000,
  )
  const select = (name: string) => page.getByRole('button', { name: `Select ${name}`, exact: true })
  const reference = async () => {
    await activateButton(select(raster))
    await expect(page.getByTestId('main-preview')).toHaveAttribute('aria-label', raster)
    await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready', {
      timeout: 30000,
    })
    const stack = page.getByRole('button', { name: /^Expand stack for DSC03277.ARW/ })
    if (await stack.isVisible()) await activateButton(stack)
    await expect(select('DSC03279.ARW')).toBeVisible()
  }
  await reference()
  const photos = await page.evaluate(async (crop) => {
    const raw = (await window.irodori.listPhotos()).photos.filter((p) =>
      p.filename.endsWith('.ARW'),
    )
    for (const [index, p] of raw.entries()) {
      await window.irodori.updateEdits(
        p.id,
        {
          noiseReduction: { luminance: 8, chroma: 52 },
          detailSharpening: { amount: 26, radius: 1, threshold: 49 },
          crop: { ...crop, quarterTurns: index % 2 === 0 ? 0 : 1, width: 0.89, height: 0.89 },
          contrast: 12,
          exposureEv: index * 0.1,
        },
        0,
      )
      const id = crypto.randomUUID()
      await window.irodori.mutateMasks(p.id, 1, {
        operations: [
          {
            kind: 'create',
            id,
            name: 'Foreground',
            gradient: { kind: 'linear', start: { x: 0.3, y: 0.25 }, end: { x: 0.7, y: 0.8 } },
          },
          {
            kind: 'update',
            id,
            texture: 12,
            light: { exposureEv: 0.4 },
            edge: { featherPx: 5, shiftPx: 1 },
          },
        ],
      })
    }
    return raw.map(({ id, filename }) => ({ id, filename }))
  }, identityCrop)
  expect(photos).toHaveLength(6)
  if (interrupt !== undefined) return interruptSavedFit(irodori, photos[5], info, interrupt)
  if (automatic) return rapidRaw(irodori, photos, info, irodori.userDataDir)
  const initialWindow = await irodori.restart(true)
  page = initialWindow.page
  await reference()
  if (rapid) return rapidRaw(initialWindow, photos, info)
  // On a Retina display the first extended canvas can start an EDR ramp
  // even when the previous SDR raster had a stable target. Observe one
  // quiet interval on the real RAW, never inside a timed selection.
  const settleDisplay = async () => {
    let generation = -1
    let changed = 0
    await expect
      .poll(
        async () => {
          const current = await page.evaluate(
            async () => (await window.irodori.getDisplayState()).generation,
          )
          if (current !== generation) {
            generation = current
            changed = performance.now()
          }
          return performance.now() - changed
        },
        { timeout: 10000, intervals: [100] },
      )
      .toBeGreaterThan(500)
  }
  const lap = async (name: string) => {
    const samples = []
    for (const photo of photos) {
      const sample = await select(photo.filename).evaluate(async (button, id) => {
        const early = () => document.querySelector<HTMLElement>('[data-testid="edited-view"]')
        const visible = (el: Element) =>
          !document.hidden &&
          el.isConnected &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        const previous = early()
        const prior = previous && visible(previous) ? { ...previous.dataset } : undefined
        let hiddenFrames = 0,
          priorFrames = 0,
          staleFrames = 0
        const start = performance.now()
        ;(button as HTMLButtonElement).click()
        while (performance.now() - start < 20000) {
          await new Promise(requestAnimationFrame)
          const quick = early()
          const shown = quick && visible(quick)
          if (!shown) {
            const others = document.querySelectorAll(
              '[data-testid="main-preview"],[data-testid="retained-preview"],[data-testid="bitmap-handoff"],[data-testid="preview-placeholder"]',
            )
            if (!Array.from(others).some(visible)) hiddenFrames++
          } else if (quick.dataset.photoId !== id || quick.dataset.revision !== '2') {
            if (
              prior?.fencedAt &&
              previous === quick &&
              quick.dataset.fencedAt === prior.fencedAt &&
              quick.dataset.photoId === prior.photoId &&
              quick.dataset.revision === prior.revision &&
              quick.dataset.targetGeneration === prior.targetGeneration
            )
              priorFrames++
            else staleFrames++
          }
          if (shown && quick.dataset.photoId === id && quick.dataset.revision === '2') {
            const { cache, revision, targetGeneration, fencedAt } = quick.dataset
            const geometry = [quick.clientWidth, quick.clientHeight, devicePixelRatio].join(':')
            await new Promise(requestAnimationFrame)
            const elapsed = performance.now() - start
            const target = await window.irodori.getDisplayState()
            if (
              early() !== quick ||
              !visible(quick) ||
              !fencedAt ||
              quick.dataset.fencedAt !== fencedAt ||
              quick.dataset.photoId !== id ||
              quick.dataset.revision !== revision ||
              quick.dataset.targetGeneration !== targetGeneration ||
              String(target.generation) !== targetGeneration ||
              geometry !== [quick.clientWidth, quick.clientHeight, devicePixelRatio].join(':') ||
              document.querySelectorAll('[data-preview-samples] svg path[d]').length !== 3
            )
              continue
            return {
              hiddenFrames,
              priorFrames,
              staleFrames,
              cache,
              revision,
              elapsed,
              mode: target.mode,
              output: JSON.stringify([
                target.mode,
                target.colorSpace,
                target.peak,
                target.headroom,
              ]),
              generation: target.generation,
              targetGeneration: Number(targetGeneration),
              status: document.querySelector('[data-testid="preview-resolution"]')?.textContent,
              histogram: document.querySelector('[data-preview-samples]') !== null,
              editing:
                document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.dataset
                  .editing === 'ready',
            }
          }
        }
        throw new Error('No matching early frame for the selected photograph.')
      }, photo.id)
      expect(sample).toMatchObject({
        staleFrames: 0,
        revision: '2',
        histogram: true,
        editing: false,
        targetGeneration: sample.generation,
      })
      expect(sample.status).toBe(
        sample.cache === 'interactive-fit' ? 'Loading full detail…' : 'Cached · Loading detail…',
      )
      samples.push(sample)
      if (name === 'first' && samples.length === 1 && sample.mode === 'hdr') {
        await settleDisplay()
        await expect(page.getByTestId('main-preview')).not.toHaveAttribute('data-editing', 'ready')
      }
    }
    info.annotations.push({ type: `six-${name}`, description: JSON.stringify(samples) })
    return samples
  }
  const first = await lap('first')
  expect(first.map((s) => s.cache)).toEqual(Array(6).fill('interactive-fit'))
  // The first extended canvas can change reported headroom (including
  // HDR -> SDR). Require a new Fit only for photos drawn on a different
  // output, then still require six hits in both measured cache laps.
  const output = first.at(-1)!.output
  if (first.some((s) => s.output !== output)) {
    const transition = await lap('display-transition')
    expect(transition.map((s) => s.output)).toEqual(Array(6).fill(output))
    expect(transition.map((s) => s.cache)).toEqual(
      first.map((s) => (s.output === output ? 'fit-cache' : 'interactive-fit')),
    )
  }
  const again = await lap('return')
  expect(again.map((s) => s.output)).toEqual(Array(6).fill(output))
  expect(again.map((s) => s.cache)).toEqual(Array(6).fill('fit-cache'))
  // Restore directly on the last unfinished RAW, without a prior selection
  // to initialize either the display target or the cache lookup.
  const last = photos.at(-1)!
  page = (await irodori.restart()).page
  const restored = page.getByTestId('edited-view')
  await expect(restored).toHaveAttribute('data-photo-id', last.id, { timeout: 15000 })
  await expect(restored).toHaveAttribute('data-cache', 'fit-cache')
  await expect(restored).toBeVisible()
  info.annotations.push({
    type: 'six-restore-fence',
    description: (await restored.getAttribute('data-fenced-at'))!,
  })
  await reference()
  const offers = await page.evaluateHandle(() => {
    const seen: string[] = []
    const stop = window.irodori.onInteractiveFit((offer) => seen.push(offer.photoId))
    return () => {
      stop()
      return seen
    }
  })
  const restarted = await lap('restart')
  expect(restarted.map((s) => s.output)).toEqual(Array(6).fill(output))
  expect(restarted.map((s) => s.cache)).toEqual(Array(6).fill('fit-cache'))
  await expect(page.getByTestId('main-preview')).toHaveAttribute(
    'data-presented-settings-revision',
    '2',
    { timeout: 45000 },
  )
  await expect(page.getByTestId('edited-view')).toBeHidden()
  expect(await offers.evaluate((done) => done())).toEqual([])
  await offers.dispose()
  const directory = join(irodori.userDataDir, 'folder-library-v1/cache/previews/edited-views')
  await expect
    .poll(async () =>
      (await readdir(directory))
        .filter((f) => f.startsWith(last.id))
        .map((f) => f.split('.').at(-1)),
    )
    .toEqual(['rgba16'])
  // Geometry reads and interruptions can leave only the uncropped source
  // resident. Compare against the same parent with the optional hint omitted.
  const partial = async (control: boolean) => {
    await reference()
    const restarted = await irodori.restart(true)
    page = restarted.page
    await reference()
    const { id, filename } = photos[0]
    await page.evaluate((id) => window.irodori.getMaskContext(id, 2), id)
    if (control) await omitFitHint(restarted.app, id)
    const start = await select(filename).evaluate((button) => {
      const time = performance.now()
      ;(button as HTMLButtonElement).click()
      return time
    })
    const quick = page.getByTestId('edited-view')
    let fitMs: number | undefined
    if (!control) {
      await expect(quick).toBeVisible({ timeout: 15000 })
      await expect(quick).toHaveAttribute('data-cache', 'interactive-fit')
      await expect(quick).toHaveAttribute('data-photo-id', id)
      fitMs = await quick.evaluate((c, start) => Number(c.dataset.fencedAt) - start, start)
    }
    const native = page.getByTestId('main-preview')
    await expect(native).toHaveAttribute('data-presented-settings-revision', '2', {
      timeout: 45000,
    })
    await expect(native).toHaveAttribute('data-editing', 'ready')
    const nativeMs = await native.evaluate(
      (c, start) => Number(c.dataset.nativeEditingReadyAt) - start,
      start,
    )
    const key = await native.getAttribute('data-masked-texture-key')
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    return { fitMs, nativeMs, key }
  }
  const candidate = await partial(false)
  expect(candidate.fitMs).toBeLessThan(candidate.nativeMs)
  if (testUiMode() === 'foreground') {
    const control = await partial(true)
    expect(candidate.key).toBe(control.key)
    expect(candidate.fitMs).toBeLessThan(control.nativeMs)
    info.annotations.push({
      type: 'partial-parent',
      description: JSON.stringify({ candidate, control }),
    })
    // Keep this out of the three fixed laps. A larger physical surface
    // and six different recipes exceed the 96 MiB renderer allowance.
    const pressure = await irodori.restart(true)
    page = pressure.page
    await reference()
    const nativeWindow = await pressure.app.browserWindow(page)
    await nativeWindow.evaluate((win) => win.maximize())
    await settleDisplay()
    const probes = []
    for (const [i, index] of [1, 2, 3, 4, 5, 4, 3, 2, 1, 0].entries()) {
      const photo = photos[index]
      const observation = await select(photo.filename).evaluate(
        async (button, { photo, interval }) => {
          const target = String((await window.irodori.getDisplayState()).generation)
          const start = performance.now()
          ;(button as HTMLButtonElement).click()
          let first: number | undefined,
            blank = 0,
            via: string | undefined
          let previous: HTMLElement | undefined, stamp: string | undefined
          const visible = (c: HTMLElement) =>
            c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          do {
            await new Promise(requestAnimationFrame)
            // Selection remounts the viewport. The detached old element
            // reports zero extent and cannot witness a newly painted image.
            const main = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')
            if (!main) {
              previous = undefined
              blank++
              continue
            }
            const surfaces = Array.from(
              main.querySelectorAll<HTMLElement>(
                '[data-testid="main-preview"],[data-testid="edited-view"],[data-testid="retained-preview"],[data-testid="bitmap-handoff"],[data-testid="preview-placeholder"]',
              ),
            ).filter(visible)
            if (!surfaces.length) blank++
            const ready = surfaces.find(
              (c) =>
                c.dataset.targetGeneration === target &&
                ((c.dataset.photoId === photo.id && c.dataset.revision === '2') ||
                  (c.dataset.presentedSourceIdentity?.includes(`/${photo.id}/`) &&
                    c.dataset.presentedSettingsRevision === '2' &&
                    c.dataset.quality === 'normal')),
            )
            const next = ready?.dataset.fencedAt ?? ready?.dataset.presentationSerial
            if (
              ready &&
              !first &&
              previous === ready &&
              next &&
              stamp === next &&
              performance.now() - start <= interval
            ) {
              first = performance.now() - start
              via = ready.dataset.cache ?? 'native'
            }
            previous = ready
            stamp = next
          } while (performance.now() - start < interval)
          const current = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
          return {
            start,
            interval,
            first,
            via,
            blank,
            elapsed: performance.now() - start,
            viewport: [innerWidth, innerHeight, devicePixelRatio],
            photoViewport: [current.clientWidth, current.clientHeight],
          }
        },
        { photo, interval: 100 * (1 + (i % 3)) },
      )
      probes.push(observation)
    }
    const latest = page.getByTestId('main-preview')
    await expect(latest).toHaveAttribute('aria-label', photos[0].filename)
    await expect(latest).toHaveAttribute('data-presented-settings-revision', '2', {
      timeout: 60000,
    })
    await expect(latest).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    const native = await latest.evaluate(
      (c, start) => ({
        nativeMs: Number(c.dataset.nativeEditingReadyAt) - start,
        identity: c.dataset.presentedSourceIdentity,
        target: c.dataset.targetGeneration,
      }),
      probes.at(-1)!.start,
    )
    info.annotations.push({ type: 'six-pressure', description: JSON.stringify({ probes, native }) })
    expect(native.nativeMs).toBeGreaterThan(0)
    await nativeWindow.evaluate((win) => win.unmaximize())
    await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
    await settleDisplay()
  }
}

// Suppress only the optional viewport hint. The real production handler,
// image preparation, and edit history are identical in both arms.
function omitFitHint(app: ElectronApplication, id: string) {
  return app.evaluate(({ ipcMain }, id) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const handler = handlers.get('preview:hdr')!
    handlers.set('preview:hdr', (...args) => {
      if (args[1] === id) args[7] = undefined
      return handler(...args)
    })
  }, id)
}

async function prepareEightMasks(
  irodori: DesktopSession,
  withDepth: boolean,
  singleStage = false,
  original = 'tests/fixtures/sony-zv1.ARW',
) {
  const { page } = irodori
  await requireEditorPreviewFeature(page, 'presentation-cache')
  await page.evaluate(async () => {
    await window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 })
    await window.irodori.setPreviewPreference('sdr')
  })
  await importPhotos(
    irodori.app,
    page,
    ['tests/fixtures/photos/alpine-lake.jpg', original],
    false,
    'renderer',
  )
  const raw = (await page.evaluate(() => window.irodori.listPhotos())).photos.find((p) =>
    p.filename.endsWith('.ARW'),
  )!
  await activateButton(page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }))
  await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready', {
    timeout: 30000,
  })
  const saved = await page.evaluate(
    async ({ id, crop, withDepth, singleStage }) => {
      if (withDepth) {
        let draft = await window.irodori.openDepthBlur(id, 0, crypto.randomUUID())
        draft = (
          await window.irodori.editDepthBlur(draft, {
            kind: 'controls',
            controls: { ...draft.controls, far: 32, near: 78, background: 14, style: 'soft' },
          })
        ).draft!
        for (const [i, sampled] of [0, 60, 0].entries()) {
          draft = (
            await window.irodori.editDepthBlur(draft, {
              kind: 'draw',
              stroke: {
                id: crypto.randomUUID(),
                mode: 'sampled',
                sampled,
                points: [{ x: draft.width * (0.32 + i * 0.1), y: draft.height * 0.55 }],
                size: 950,
                feather: 30,
                strength: 100,
              },
            })
          ).draft!
        }
        await window.irodori.editDepthBlur(draft, { kind: 'apply' })
      }
      const revision = withDepth ? 1 : 0
      if (singleStage) {
        if (!withDepth) {
          const mask = crypto.randomUUID()
          await window.irodori.mutateMasks(id, 0, {
            operations: [
              {
                kind: 'create',
                id: mask,
                name: 'Sky',
                gradient: { kind: 'linear', start: { x: 0.1, y: 0.15 }, end: { x: 0.8, y: 0.7 } },
              },
              { kind: 'update', id: mask, light: { exposureEv: 0.75 }, color: { saturation: 22 } },
            ],
          })
        }
        return window.irodori.getEditHistory(id)
      }
      await window.irodori.updateEdits(
        id,
        {
          crop,
          contrast: 10,
          exposureEv: -0.35,
          noiseReduction: withDepth ? { luminance: 10, chroma: 57 } : { luminance: 7, chroma: 53 },
          detailSharpening: withDepth
            ? { amount: 26, radius: 1, threshold: 49 }
            : { amount: 35, radius: 1.4, threshold: 40 },
        },
        revision,
      )
      const ids = Array.from({ length: 8 }, () => crypto.randomUUID())
      const texture = withDepth ? [4, 4, 0, 0, 0, 0, 13, 0] : [0, 5, 9, 9, -29, 0, 0, -42]
      const feather = withDepth ? [0, 0, 5, 0, 0, 0, 0, 0] : [6, 10, 8, 9, 6, 7, 0, 5]
      await window.irodori.mutateMasks(id, revision + 1, {
        operations: ids.flatMap((id, i) => [
          { kind: 'create' as const, id, name: `Detail ${i + 1}` },
          {
            kind: 'stroke' as const,
            id,
            stroke: {
              mode: 'add' as const,
              radius: 0.14,
              feather: 0.7,
              points: [
                { x: 0.1 + i * 0.095, y: 0.16 },
                { x: 0.68, y: 0.7 },
              ],
            },
          },
          {
            kind: 'update' as const,
            id,
            texture: texture[i],
            light: { exposureEv: i === 3 ? 1.1 : 0.05 },
            edge: { featherPx: feather[i], shiftPx: i === (withDepth ? 2 : 7) ? 2 : 0 },
          },
        ]),
      })
      return window.irodori.getEditHistory(id)
    },
    {
      id: raw.id,
      withDepth,
      singleStage,
      crop: withDepth
        ? { ...identityCrop, width: 0.72, height: 0.72, centerX: 0.423, centerY: 0.554 }
        : { ...identityCrop, width: 0.88 },
    },
  )
  const revision = singleStage ? '1' : withDepth ? '3' : '2'
  expect(String(saved.revision)).toBe(revision)
  if (withDepth) expect(saved.settings.depthBlur?.strokes).toHaveLength(3)
  return { raw, saved, revision }
}

// Run both cold processes on the physical monitor profile. Switching
// between forced sRGB and Display P3 invalidates compositor hashes.
test.describe(() => {
  test.use({ hdrDisplay: true })
  for (const withDepth of [false, true])
    test(
      `single-stage RAW ${withDepth ? 'saved blur' : 'point gradient'} compares first edited view with no Fit`,
      foregroundTest(
        'Observe the actual edited canvas, native detail and the no-hint control on the same display.',
      ),
      async ({ irodori }, info) => {
        test.setTimeout(180000)
        const { raw, revision, saved } = await prepareEightMasks(irodori, withDepth, true)
        const samples = []
        for (const offer of [true, false]) {
          const { app, page } = await irodori.restart(true)
          await setEditorContentSize(app, page, 1440, 900)
          const main = page.getByTestId('main-preview')
          await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
          await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
          if (!offer) await omitFitHint(app, raw.id)
          const sample = await page
            .getByRole('button', { name: `Select ${raw.filename}`, exact: true })
            .evaluate(
              async (button, { id, revision }) => {
                const start = performance.now()
                let firstMs: number | undefined,
                  blank = 0,
                  provenance = 'native'
                const shown = (el: HTMLElement | null) =>
                  el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
                ;(button as HTMLButtonElement).click()
                while (performance.now() - start < 60000) {
                  await new Promise(requestAnimationFrame)
                  const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
                  const c = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
                  if (!shown(quick) && !shown(c)) blank++
                  if (
                    shown(quick) &&
                    quick?.dataset.photoId === id &&
                    quick.dataset.revision === revision &&
                    !firstMs
                  ) {
                    provenance = quick.dataset.cache!
                    firstMs = performance.now() - start
                  }
                  if (
                    shown(c) &&
                    c?.dataset.src?.includes(`/${id}/`) &&
                    c.dataset.presentedSettingsRevision === revision &&
                    c.dataset.editing === 'ready' &&
                    c.dataset.quality === 'normal' &&
                    c.dataset.completedEditSerial === c.dataset.requestedSerial
                  ) {
                    const nativeMs = performance.now() - start
                    return {
                      firstMs: firstMs ?? nativeMs,
                      nativeMs,
                      blank,
                      provenance,
                      source: c.dataset.presentedSourceIdentity,
                      target: c.dataset.targetGeneration,
                      frame: c.dataset.frameTimings,
                    }
                  }
                }
                throw Error('No matching native RAW after 60s.')
              },
              { id: raw.id, revision },
            )
          const diagnostics = await page.evaluate(() => window.irodori.getPreviewDiagnostics())
          const display = await page.evaluate(() => window.irodori.getDisplayState())
          expect(sample.target).toBe(String(display.generation))
          // The native receipt can precede Chromium's compositor. The timing
          // above is frozen; sample actual pixels only after a paint opportunity.
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          )
          const viewport = await main.boundingBox()
          const digest = await (
            await app.browserWindow(page)
          ).evaluate(async (win, b) => {
            const bytes = (
              await win.capturePage({
                x: Math.round(b.x + b.width / 2) - 90,
                y: Math.round(b.y + b.height / 2) - 60,
                width: 180,
                height: 120,
              })
            ).toBitmap()
            return process
              .getBuiltinModule('node:crypto')!
              .createHash('sha256')
              .update(bytes)
              .digest('hex')
          }, viewport!)
          samples.push({ ...sample, digest, offer, diagnostics, space: display.colorSpace })
          await expect(
            page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }),
          ).toBeVisible()
          expect(await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)).toEqual(
            saved,
          )
          await activateButton(
            page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }),
          )
        }
        info.annotations.push({
          type: withDepth ? 'blur-only' : 'point-only',
          description: JSON.stringify(samples),
        })
        expect(samples[1].provenance).toBe('native')
        expect(samples[0].space).toBe(samples[1].space)
        expect(samples[0].source?.split(':').at(-1)).toEqual(samples[1].source?.split(':').at(-1))
        expect(samples[0].digest).toBe(samples[1].digest)
      },
    )
})

for (const scenario of [
  'the first native reply held',
  'a superseded cold projection',
  'both projection and native held',
])
  test(
    `consecutive Depth gestures with ${scenario}`,
    foregroundTest(
      'Real controls, an out-of-order reply and fenced Photo feedback before native readiness.',
    ),
    async ({ irodori }, info) => {
      test.setTimeout(150000)
      const combined = scenario === 'both projection and native held'
      const cold = scenario !== 'the first native reply held'
      const { raw, saved } = await prepareEightMasks(irodori, true)
      const { app, page } = irodori
      await activateButton(
        page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }),
      )
      const main = page.getByTestId('main-preview')
      await expect(main).toHaveAttribute(
        'data-presented-settings-revision',
        String(saved.revision),
        { timeout: 60000 },
      )
      const panel = page.getByRole('region', { name: 'Depth Blur' })
      await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
      await activateButton(panel.getByRole('button', { name: 'Edit depth map' }))
      const surface = page.getByTestId('depth-surface')
      await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
      const gate = await app.evaluateHandle(
        ({ ipcMain }, { cold, combined }) => {
          type Handler = (...a: unknown[]) => Promise<unknown>
          const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
            ._invokeHandlers
          const original = handlers.get('depth:frame')!
          let release!: () => void
          const wait = new Promise<void>((r) => {
            release = r
          })
          let project!: () => void
          const waitProjection = new Promise<void>((r) => {
            project = r
          })
          const record = { sources: 0, held: '', armed: false, projected: false }
          handlers.set('depth:frame', async (...args) => {
            if (args[3] === 'draft-source') {
              record.sources++
              if (combined && record.sources === 1) {
                const result = await original(...args)
                record.projected = true
                await waitProjection
                return result
              }
              if (cold && record.sources === 1) await waitProjection
            } else if ((!cold || combined) && record.armed && !record.held) {
              record.held = String(args[2])
              const result = await original(...args)
              await wait
              return result
            }
            return original(...args)
          })
          return {
            arm: () => {
              record.armed = true
            },
            read: () => record,
            release,
            project,
            close() {
              project()
              release()
              handlers.set('depth:frame', original)
            },
          }
        },
        { cold, combined },
      )
      const visibility = await page.evaluateHandle(photoVisibility)
      const memory = await workingSet(irodori)
      try {
        await activateButton(panel.getByRole('button', { name: 'Photo', exact: true }))
        await expect(surface).toHaveAttribute('data-depth-view', 'photo', { timeout: 60000 })
        await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
        if (!cold)
          await expect(surface).toHaveAttribute('data-photo-draft-ready', 'true', {
            timeout: 30000,
          })
        const focus = panel.getByRole('slider', { name: 'Far focus boundary', exact: true })
        const radius = panel.getByRole('slider', { name: 'Background blur', exact: true })
        await radius.scrollIntoViewIfNeeded()
        const box = (await radius.boundingBox())!
        const at = (p: number) => page.mouse.move(box.x + p * box.width, box.y + box.height / 2)
        if (combined)
          await expect
            .poll(() => gate.evaluate((g) => g.read().projected), { timeout: 30000 })
            .toBe(true)
        const acceptedRadius = await radius.inputValue()
        await gate.evaluate((g) => g.arm())
        const initial = await main.getAttribute('data-preview-request-id')
        await focus.press('ArrowRight')
        await page.waitForFunction(
          (old) =>
            document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.dataset
              .previewRequestId !== old,
          initial,
          { polling: 'raf', timeout: 5000 },
        )
        const first = await main.getAttribute('data-preview-request-id')
        const now = performance.now()
        if (cold) {
          await gate.evaluate((g) => g.project())
          if (!combined)
            await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
          await expect
            .poll(
              () => surface.evaluate((c) => c.dataset.photoDraftError || c.dataset.photoDraftReady),
              { timeout: 30000 },
            )
            .toBe('true')
        }
        const observe = await page.evaluateHandle(
          ({ visibility, photoId }) => {
            let blank = 0,
              stale = 0,
              tick = 0
            const viewport = document.querySelector<HTMLElement>(
              '[data-testid="preview-viewport"]',
            )!
            const sample = () => {
              const draft = viewport.querySelector('canvas[data-depth-draft]')
              const state = visibility.sample(viewport, photoId)
              if (state === 'stale') stale++
              if (!(draft && visibility.visible(draft)) && state === 'blank') blank++
              tick = requestAnimationFrame(sample)
            }
            tick = requestAnimationFrame(sample)
            return () => {
              cancelAnimationFrame(tick)
              return { blank, stale }
            }
          },
          { visibility, photoId: raw.id },
        )
        await at(0.42)
        await page.mouse.down()
        const startMs = performance.now() - now
        const responses = []
        for (const position of [0.75, 0.28]) {
          await at(position)
          const value = Number(await radius.inputValue())
          responses.push(
            await surface.evaluate(
              async (el, { value, id }) => {
                const start = performance.now()
                while (performance.now() - start < 600) {
                  await new Promise(requestAnimationFrame)
                  const canvas = el.querySelector<HTMLCanvasElement>('canvas[data-depth-draft]')
                  const stamp = canvas?.dataset.depthDraft
                  if (!stamp || !canvas) continue
                  const d = JSON.parse(stamp)
                  if (d.photoId !== id || JSON.parse(d.recipe).background !== value) continue
                  const config = canvas.getContext('webgpu')?.getConfiguration()
                  if (!config) continue
                  await config.device.queue.onSubmittedWorkDone()
                  await new Promise(requestAnimationFrame)
                  if (
                    canvas.dataset.depthDraft === stamp &&
                    canvas.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
                  )
                    return {
                      serial: d.serial,
                      generation: d.generation,
                      value,
                      ms: performance.now() - start,
                    }
                }
                return null
              },
              { value, id: raw.id },
            ),
          )
        }
        let restored: string | null = null
        if (combined) {
          await page.keyboard.press('Escape')
          await page.mouse.up()
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          )
          restored = await surface.evaluate((el) => {
            const draft = el.querySelector<HTMLElement>('canvas[data-depth-draft]')
            if (
              !draft?.dataset.depthDraft ||
              !draft.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
            )
              return null
            return String(JSON.parse(JSON.parse(draft.dataset.depthDraft).recipe).background)
          })
          expect(await main.getAttribute('data-preview-request-id')).toBe(first)
          await at(0.42)
          await page.mouse.down()
          await at(0.67)
        }
        await page.mouse.up()
        await expect(main).not.toHaveAttribute('data-preview-request-id', first!, { timeout: 5000 })
        const latest = await main.getAttribute('data-preview-request-id')
        await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
        await expect(main).toHaveAttribute('data-quality', 'normal', { timeout: 60000 })
        const receipt = await gate.evaluate((g) => g.read())
        await gate.evaluate((g) => g.release())
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        )
        const { blank, stale } = await observe.evaluate((stop) => stop())
        await observe.dispose()
        info.annotations.push({
          type: 'consecutive',
          description: JSON.stringify({
            cold,
            combined,
            restored,
            acceptedRadius,
            stale,
            ...receipt,
            startMs,
            blank,
            responses,
            peakKiB: await memory.evaluate((stop) => stop()),
          }),
        })
        expect(await main.getAttribute('data-preview-request-id')).toBe(latest)
        if (combined) {
          expect(receipt.held).toBe(first)
          expect(restored).toBe(acceptedRadius)
        }
        expect(stale).toBe(0)
        expect(receipt.sources).toBeLessThanOrEqual(2)
        if (!cold) {
          expect(receipt.held).toBe(first)
          expect(startMs).toBeLessThan(100)
        }
        expect(responses.every(Boolean)).toBe(true)
        expect(blank).toBe(0)
        await at(0.45)
        await page.mouse.down()
        await at(0.65)
        await page.keyboard.press('Escape')
        await page.mouse.up()
        await expect(surface.locator('canvas[data-depth-draft]')).toHaveCount(0)
        await activateButton(panel.getByRole('button', { name: 'Cancel', exact: true }))
        expect(await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)).toEqual(
          saved,
        )
      } finally {
        await page.mouse.up()
        await gate.evaluate((g) => g.close())
        await memory.evaluate((stop) => stop())
        await Promise.all([visibility.dispose(), memory.dispose(), gate.dispose()])
      }
    },
  )

test(
  'constrained native Texture finishes with the same pixels as no Fit on a Sony RAW',
  foregroundTest(
    'Verify worker ownership under a 3072/6144 MiB RAM/GPU policy on the real editor.',
  ),
  async ({ irodori }, info) => {
    test.setTimeout(120000)
    const { raw, saved } = await prepareEightMasks(irodori, false, true)
    await irodori.page.evaluate(
      async ({ id, root, revision }) => {
        await window.irodori.setResourceSettings({ version: 1, ramMiB: 3072, vramMiB: 6144 })
        await window.irodori.mutateMasks(id, revision, {
          operations: [{ kind: 'update', id: root, texture: 12 }],
        })
      },
      { id: raw.id, root: saved.settings.maskStack[0].id, revision: saved.revision },
    )
    const results = []
    for (const offer of [false, true]) {
      const { app, page } = await irodori.restart(true)
      const main = page.getByTestId('main-preview')
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      if (!offer) await omitFitHint(app, raw.id)
      const start = await page.evaluate(() => performance.now())
      await activateButton(
        page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }),
      )
      const result = await page.evaluate(
        async ({ id, start }) => {
          let offered = false
          while (performance.now() - start < 30000) {
            const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
            if (
              quick?.dataset.photoId === id &&
              quick.checkVisibility({ checkVisibilityCSS: true })
            )
              offered = true
            const c = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
            if (
              c?.dataset.presentedSourceIdentity?.includes(`/${id}/`) &&
              c.dataset.editing === 'ready'
            )
              return {
                offered,
                native: Number(c.dataset.nativeEditingReadyAt) - start,
                source: c.dataset.presentedSourceIdentity.split(':').at(-1),
              }
            const error = document.querySelector(
              '[data-testid="preview-error"],[data-testid="preview-gpu-error"]',
            )
            if (error) return { offered, error: error.textContent }
            await new Promise(requestAnimationFrame)
          }
          return { offered, error: 'timeout' }
        },
        { id: raw.id, start },
      )
      info.annotations.push({
        type: 'constrained',
        description: JSON.stringify({ offer, ...result }),
      })
      expect(result.error).toBeUndefined()
      expect(result.native).toBeGreaterThan(0)
      await expect(main).toHaveAttribute('data-presented-settings-revision', '2')
      await expect(main).toHaveAttribute('data-quality', 'normal')
      const cache = join(
        irodori.userDataDir,
        'folder-library-v1/cache/previews',
        PREVIEW_ASSET_VERSION,
      )
      const entries = (await readdir(cache)).filter((n) => n.startsWith(raw.id))
      const records = await Promise.all(
        entries.map(async (name) =>
          JSON.parse(await readFile(join(cache, name, 'entry.json'), 'utf8')),
        ),
      )
      const stack = records.find((e) => e.maskStackFiles)?.maskStackFiles
      expect(stack?.candidate.sha256).toMatch(/^[a-f0-9]{64}$/)
      results.push({
        offered: result.offered,
        pixels: [result.source, stack.candidate.sha256, stack.union.sha256],
      })
      await activateButton(
        page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }),
      )
      await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
    }
    expect(results[0].offered).toBe(false)
    expect(results[1].pixels).toEqual(results[0].pixels)
  },
)

test('a same-size corrupt Depth parent is quarantined for the next frozen request', async ({
  irodori,
}, info) => {
  await damagedParent(irodori, info, false)
})
test('a missing generated Depth parent is rebuilt once inside the frozen request', async ({
  irodori,
}, info) => {
  await damagedParent(irodori, info, true)
})
async function damagedParent(irodori: DesktopSession, info: TestInfo, missing: boolean) {
  test.setTimeout(120000)
  const { raw } = await prepareEightMasks(irodori, true, true)
  const { page } = irodori
  const target = await page.evaluate(async (id) => {
    const api = window.irodori
    const saved = await api.getEdits(id)
    const draft = await api.openDepthBlur(id, saved.revision, crypto.randomUUID())
    return (await api.editDepthBlur(draft, { kind: 'show', view: 'photo' })).draft!
  }, raw.id)
  const projection = async () =>
    page.evaluate(async (draft) => {
      const token = crypto.randomUUID()
      const p = await window.irodori.requestDepthBlurFrame(draft, token, 'draft-source', {
        ramBytes: 0,
        vramBytes: 0,
      })
      return { token, hash: p.linear?.sha256 }
    }, target)
  const parent = await projection()
  const render = async () =>
    page.evaluate(async (draft) => {
      const api = window.irodori
      const token = crypto.randomUUID()
      try {
        const start = performance.now()
        const frame = await api.requestDepthBlurFrame(draft, token, 'hdr', {
          ramBytes: 0,
          vramBytes: 0,
        })
        return {
          ms: performance.now() - start,
          hash: frame.linear!.sha256,
          renderId: frame.renderId,
        }
      } finally {
        await api.releaseFullPreview(token)
      }
    }, target)
  const sibling = await render()
  const cache = join(irodori.userDataDir, 'folder-library-v1/cache/previews', PREVIEW_ASSET_VERSION)
  const entries = (await readdir(cache)).filter((n) => n.startsWith(raw.id))
  const matching = []
  for (const name of entries) {
    const entry = JSON.parse(await readFile(join(cache, name, 'entry.json'), 'utf8'))
    if (entry.linear?.sha256 === parent.hash) matching.push(name)
  }
  expect(matching).toHaveLength(1)
  const path = join(cache, matching[0], 'linear.f32')
  if (missing) await unlink(path)
  else {
    const file = await open(path, 'r+')
    try {
      const byte = Buffer.alloc(1)
      await file.read(byte, 0, 1, 4096)
      byte[0] ^= 1
      await file.write(byte, 0, 1, 4096)
    } finally {
      await file.close()
    }
  }
  const change = async (background: number) =>
    Object.assign(
      target,
      await page.evaluate(
        async ({ draft, background }) =>
          (
            await window.irodori.editDepthBlur(draft, {
              kind: 'controls',
              controls: { ...draft.controls, background },
            })
          ).draft!,
        { draft: target, background },
      ),
    )
  const original = target.controls.background
  try {
    await change(29)
    if (!missing) await expect(render()).rejects.toThrow(/damaged.*strip/i)
    const retry = await render().catch((e: Error) => ({ error: e.message }))
    info.annotations.push({
      type: 'parent-retry',
      description: JSON.stringify({ missing, ...retry }),
    })
    if ('error' in retry) throw Error(retry.error)
    expect(retry.hash).not.toBe(parent.hash)
    await change(original)
    expect((await render()).hash).toBe(sibling.hash)
    await change(33)
    const next = await render()
    await page.evaluate((d) => window.irodori.editDepthBlur(d, { kind: 'apply' }), target)
    const fresh = await page.evaluate(async (id) => {
      const token = crypto.randomUUID()
      try {
        return (
          await window.irodori.requestHdrPreview(id, token, true, 'sdr', undefined, {
            ramBytes: 0,
            vramBytes: 0,
          })
        )?.linear.sha256
      } finally {
        await window.irodori.releaseFullPreview(token)
      }
    }, raw.id)
    expect(next.hash).toEqual(fresh)
  } finally {
    await page.evaluate((token) => window.irodori.releaseFullPreview(token), parent.token)
  }
}

test('three new RAW blur saves match forced sensor preparations after a warm projection', async ({
  irodori,
}, info) => {
  await checkDepthSaves(irodori, info)
})

if (process.env.IRODORI_SONY_DEPTH === '1')
  for (const file of [
    'carpet-high-iso/originals/DSC03483.ARW',
    'forest-bracket/originals/DSC03278.ARW',
  ])
    test(`Depth parent comparison on ${file}`, async ({ irodori }, info) => {
      await checkDepthSaves(irodori, info, `assets/tests/images/raw/sony-zv-1a/${file}`)
    })

async function checkDepthSaves(irodori: DesktopSession, info: TestInfo, original?: string) {
  test.setTimeout(180000)
  const { raw } = await prepareEightMasks(irodori, true, true, original)
  const { page } = irodori
  const memory = await workingSet(irodori)
  const samples = []
  try {
    for (const [far, background] of [
      [37, 19],
      [37, 32],
      [28, 21],
    ]) {
      const sample = await page.evaluate(
        async ({ id, far, background }) => {
          const api = window.irodori
          const state = await api.getEdits(id)
          const draft = await api.openDepthBlur(id, state.revision, crypto.randomUUID())
          const photo = (await api.editDepthBlur(draft, { kind: 'show', view: 'photo' })).draft!
          const token = crypto.randomUUID()
          const reservation = { ramBytes: 0, vramBytes: 0 }
          const parent = await api.requestDepthBlurFrame(photo, token, 'draft-source', reservation)
          const before = performance.now()
          const next = (
            await api.editDepthBlur(photo, {
              kind: 'controls',
              controls: { ...photo.controls, far, background },
            })
          ).draft!
          await api.editDepthBlur(next, { kind: 'apply' })
          const saved = await api.getEdits(id)
          const saveMs = performance.now() - before
          const render = async (regenerate: boolean) => {
            const request = crypto.randomUUID(),
              start = performance.now()
            try {
              const frame = await api.requestHdrPreview(
                id,
                request,
                regenerate,
                'sdr',
                undefined,
                reservation,
              )
              if (
                !frame ||
                frame.settingsRevision !== saved.revision ||
                frame.requestId !== request
              )
                throw Error('Stale depth result')
              const elapsed = performance.now() - start
              const diagnostics = await api.getPreviewDiagnostics()
              return {
                elapsed,
                hash: frame.linear.sha256,
                strips: frame.linear.hdr.strips.map((s) => s.sha256),
                renderId: frame.renderId,
                diagnostics,
              }
            } finally {
              await api.releaseFullPreview(request)
            }
          }
          try {
            const warm = await render(false)
            const fresh = await render(true)
            return {
              warm,
              fresh,
              parent: parent.linear!.sha256,
              saveMs,
              revision: saved.revision,
              controls: saved.settings.depthBlur?.controls,
            }
          } finally {
            await api.releaseFullPreview(token)
          }
        },
        { id: raw.id, far, background },
      )
      samples.push(sample)
      expect(sample.controls).toMatchObject({ far, background })
      expect(sample.warm.hash).not.toBe(sample.parent)
      expect(sample.warm.hash).toEqual(sample.fresh.hash)
      expect(sample.warm.strips).toEqual(sample.fresh.strips)
      expect(sample.warm.renderId).toBe(sample.fresh.renderId)
    }
    expect(new Set(samples.map((s) => s.warm.hash)).size).toBe(3)
    expect(new Set(samples.map((s) => s.parent)).size).toBe(1)
  } finally {
    const peakKiB = await memory.evaluate((stop) => stop())
    await memory.dispose()
    info.annotations.push({
      type: 'depth-saves',
      description: JSON.stringify({ peakKiB, samples, source: raw.filename }),
    })
  }
  for (const { warm, fresh } of samples) {
    expect(warm.diagnostics?.timings?.workerDepthParentMs).toBeGreaterThan(0)
    expect(warm.diagnostics?.timings?.workerSensorSourceMs).toBeUndefined()
    expect(warm.diagnostics?.timings?.workerDepthStandalone).toBe(0)
    expect(fresh.diagnostics?.timings?.workerDepthParentMs).toBeUndefined()
    expect(fresh.diagnostics?.timings?.workerSensorSourceMs).toBeGreaterThanOrEqual(0)
  }
}

async function checkColdFit(irodori: DesktopSession, withDepth: boolean) {
  test.setTimeout(withDepth ? 180000 : 110000)
  const { raw, saved, revision } = await prepareEightMasks(irodori, withDepth)
  // Only the fixture profile is cleared. Neither a source nor a finished view
  // can satisfy the next request.
  const restarted = await irodori.restart(true)
  let page = restarted.page
  const canvas = page.getByTestId('main-preview')
  const early = page.getByTestId('edited-view')
  // Keep the original assertion/RAF clocks, but compare both arms at the
  // same presenter milestone too. A Playwright locator can wake much later
  // than the draw it observed. Read diagnostics only after the timed interval.
  const nativeReceipt = async (surface: typeof canvas, start: number) => {
    const reading = await surface.evaluate(async (element, start) => {
      const d = element.dataset
      const draw = {
        readyMs: Number(d.nativeEditingReadyAt) - start,
        source: d.presentedSourceIdentity,
        revision: d.presentedSettingsRevision,
        target: d.targetGeneration,
        serial: d.presentationSerial,
        quality: d.quality,
        request: d.previewRequestId,
        admissionMs: Number(d.sourceAdmissionFinishedAt) - start,
        requestMs: Number(d.sourceRequestStartedAt) - start,
        load: JSON.parse(d.loadTimings ?? '{}'),
        draw: JSON.parse(d.frameTimings ?? '{}'),
        gpu: JSON.parse(d.gpuFrameTimings ?? 'null'),
        memory: {
          ram: Number(d.allocatedRamBytes),
          gpu: Number(d.allocatedGpuBytes),
          ramLimit: Number(d.ramBudgetBytes),
          gpuLimit: Number(d.vramBudgetBytes),
        },
      }
      const target = await window.irodori.getDisplayState()
      const diagnostics = await window.irodori.getPreviewDiagnostics()
      const timings =
        diagnostics?.photoId &&
        draw.source?.includes(`/${diagnostics.photoId}/`) &&
        String(diagnostics.revision) === draw.revision
          ? diagnostics.timings
          : undefined
      return {
        ...draw,
        generation: target.generation,
        output: [target.mode, target.colorSpace, target.peak],
        preparationMs: timings?.preparationMs,
        compositionMs: timings?.maskOrderedCompositionMs,
        timings,
      }
    }, start)
    expect(reading.source).toContain(`/${raw.id}/`)
    expect(reading).toMatchObject({ revision, quality: 'normal' })
    expect(reading.target).toBe(String(reading.generation))
    expect(Number(reading.serial)).toBeGreaterThan(0)
    expect(reading.readyMs).toBeGreaterThan(0)
    return reading
  }
  await expect(canvas).toHaveAttribute('aria-label', 'alpine-lake.jpg')
  await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
  const timeline = await rawTimeline(restarted.app, raw.id)
  const { started, firstMs } = await selectColdFit(
    page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }),
    raw.id,
    revision,
  )
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute(
    'data-resolution',
    'interactive-fit',
    { timeout: 15000 },
  )
  await expect(early).toBeVisible()
  await expect(early).toHaveAttribute('data-photo-id', raw.id)
  await expect(early).toHaveAttribute('data-revision', revision)
  const histogram = page.locator('[data-preview-samples]')
  await expect(histogram).toHaveAttribute('data-preview-samples', '65536')
  await expect(histogram.getByRole('status')).toHaveText('Preview / Rec.2020 · HDR content')
  await expect(histogram.locator('svg path[d]')).toHaveCount(3)
  await expect(page.getByTestId('preview-resolution')).toHaveText('Loading full detail…')
  const observeHandoff = await page.evaluateHandle(() => {
    const changes: string[] = []
    const intervals: { phase: string; at: number; target?: string; profile?: string }[] = []
    let active = true
    const monitor = () => {
      if (!active) return
      const status = document.querySelector('[data-testid="preview-resolution"]')!.textContent
      const visible = ['edited-view', 'main-preview'].some(
        (id) =>
          getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!).visibility ===
          'visible',
      )
      const graph = document.querySelectorAll('[aria-label="Histogram tonal value"] path[d]').length
      const control = document.querySelector<HTMLInputElement>('input[type="range"]:not(:disabled)')
      if (
        !usable &&
        control &&
        control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.dataset.editing ===
          'ready'
      )
        usable = performance.now()
      const mode = document.querySelector(
        '[aria-label="Preview display mode"] option:checked',
      )?.textContent
      const phase = `${status}:${visible}:${graph}:${mode}`
      if (changes.at(-1) !== phase) {
        changes.push(phase)
        const c = ['edited-view', 'main-preview']
          .map((id) => document.querySelector<HTMLCanvasElement>(`[data-testid="${id}"]`))
          .find((el) => el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        intervals.push({
          phase,
          at: performance.now(),
          target: c?.dataset.targetGeneration,
          profile: c?.getContext('webgpu')?.getConfiguration()?.colorSpace,
        })
      }
      requestAnimationFrame(monitor)
    }
    let usable: number | undefined
    monitor()
    return () => {
      active = false
      return { changes, intervals, usable }
    }
  })
  await expect(canvas).not.toHaveAttribute('data-editing', 'ready')
  await expect(canvas).toBeHidden()
  const fenceMs = (await early.evaluate((c) => Number(c.dataset.fencedAt))) - started
  const requestMs =
    (await canvas.evaluate((c) => Number(c.dataset.sourceRequestStartedAt))) - started
  let nativeWindow = await restarted.app.browserWindow(page)
  const box = (await early.boundingBox())!
  const capture = async () => {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    const pixels = await nativeWindow.evaluate(async (win, box) => {
      const bitmap = await win.capturePage(
        {
          x: Math.round(box.x + box.width / 2) - 150,
          y: Math.round(box.y + box.height / 2) - 92,
          width: 300,
          height: 184,
        },
        { stayHidden: true },
      )
      return bitmap.toBitmap().toString('base64')
    }, box)
    return Buffer.from(pixels, 'base64')
  }
  const sample = await capture()
  await expect(early).toBeVisible()
  const directory = join(irodori.userDataDir, 'folder-library-v1/cache/previews/edited-views')
  expect(
    (await readdir(directory).catch(() => [])).some(
      (f) => f.startsWith(raw.id) && f.endsWith('.rgba16'),
    ),
  ).toBe(false)
  await expect(canvas).toHaveAttribute('data-presented-settings-revision', revision, {
    timeout: 60000,
  })
  await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 20000 })
  await expect(early).toBeHidden()
  await expect(canvas).toBeVisible()
  const nativeMs = (await page.evaluate(() => performance.now())) - started
  const native = await capture()
  const ready = await nativeReceipt(canvas, started)
  const jobs = await timeline.evaluate((stop) => stop())
  await timeline.dispose()
  await expect(histogram).toHaveCount(0)
  await expect(page.locator('[data-samples="65536"]')).toHaveAttribute('data-pending', 'false')
  const handoff = await observeHandoff.evaluate((stop) => stop())
  test.info().annotations.push({
    type: 'fit-handoff',
    description: JSON.stringify({ handoff, ready, jobs, firstMs, started }),
  })
  expect
    .soft(handoff.changes)
    .toEqual(['Loading full detail…:true:3:SDR', 'Full resolution:true:3:SDR'])
  await observeHandoff.dispose()
  expect(native.length).toBeGreaterThan(0)
  expect(sample).toHaveLength(native.length)
  let error = 0
  for (let i = 0; i < native.length; i++) if (i % 4 !== 3) error += Math.abs(sample[i] - native[i])
  const meanError = error / (native.length * 0.75)
  const cache = join(directory, '..', PREVIEW_ASSET_VERSION)
  const receipts = async () => {
    const entries = (await readdir(cache)).filter((f) => f.startsWith(raw.id))
    const sources = await Promise.all(
      entries.map(async (f) => {
        expect(await readdir(join(cache, f))).not.toContain('interactive-fit.rgba16')
        return JSON.parse(await readFile(join(cache, f, 'entry.json'), 'utf8'))
      }),
    )
    const source = sources.find(
      (e) =>
        e.diagnostics?.timings?.workerUnpackMs || e.diagnostics?.timings?.workerNativeRawSourceMs,
    )
    const stack = sources.find((e) => e.maskStackFiles)?.maskStackFiles
    expect(source).toBeDefined()
    expect(source.firstSurface).toBeUndefined()
    expect(stack?.key).toMatch(/^[a-f0-9]{64}$/)
    return {
      worker: source.diagnostics.timings,
      hashes: [
        source.linear.sha256,
        stack.parentSha256,
        stack.key,
        stack.candidate.sha256,
        stack.union.sha256,
      ],
    }
  }
  const { worker, hashes } = await receipts()
  expect(worker.workerInteractiveFitMs).toBeGreaterThan(0)
  expect(meanError).toBeLessThan(8)
  let controlMs: number | undefined
  let noFit: Awaited<ReturnType<typeof nativeReceipt>> | undefined
  let restoredRequestToFenceMs: number | undefined
  if (testUiMode() === 'foreground') {
    // Same saved edit stack and source miss. Suppress only the optional viewport
    // hint at the main IPC boundary; the original production handler still runs.
    await activateButton(page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }))
    await expect(canvas).toHaveAttribute('aria-label', 'alpine-lake.jpg')
    const control = await irodori.restart(true)
    page = control.page
    nativeWindow = await control.app.browserWindow(page)
    const main = page.getByTestId('main-preview')
    await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
    await omitFitHint(control.app, raw.id)
    const timing = await page
      .getByRole('button', { name: `Select ${raw.filename}`, exact: true })
      .evaluate(
        async (button, { id, revision }) => {
          const start = performance.now()
          ;(button as HTMLButtonElement).click()
          while (performance.now() - start < 60000) {
            await new Promise(requestAnimationFrame)
            const early = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
            if (early?.dataset.photoId === id && getComputedStyle(early).visibility === 'visible')
              throw new Error('Control was not a cold open.')
            const canvas = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
            if (
              canvas?.dataset.presentedSettingsRevision === revision &&
              getComputedStyle(canvas).visibility === 'visible'
            ) {
              await new Promise(requestAnimationFrame)
              return { start, elapsed: performance.now() - start }
            }
          }
          throw new Error('No native frame on the control open.')
        },
        { id: raw.id, revision },
      )
    controlMs = timing.elapsed
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 20000 })
    noFit = await nativeReceipt(main, timing.start)
    const reference = await receipts()
    expect(reference.worker.workerInteractiveFitMs).toBeUndefined()
    expect(reference.hashes).toEqual(hashes)
    expect((await capture()).equals(native)).toBe(true)
    expect(firstMs).toBeLessThan(controlMs)
    if (withDepth) {
      // Reopen directly on the RAW with the app preview cache cold. No click
      // or prior photo should be necessary to initialize the Fit viewport.
      page = (await irodori.restart(true)).page
      const restored = page.getByTestId('edited-view')
      await expect(restored).toBeVisible({ timeout: 15000 })
      await expect(restored).toHaveAttribute('data-photo-id', raw.id)
      await expect(restored).toHaveAttribute('data-cache', 'interactive-fit')
      await expect(restored).toHaveAttribute('data-revision', revision)
      const target = await page.evaluate(() => window.irodori.getDisplayState())
      await expect(restored).toHaveAttribute('data-target-generation', String(target.generation))
      const full = page.getByTestId('main-preview')
      await expect(full).toBeHidden()
      restoredRequestToFenceMs =
        (await restored.evaluate((c) => Number(c.dataset.fencedAt))) -
        (await full.evaluate((c) => Number(c.dataset.sourceRequestStartedAt)))
      await expect(full).toHaveAttribute('data-presented-settings-revision', revision, {
        timeout: 60000,
      })
      await expect(full).toBeVisible()
      await expect(restored).toBeHidden()
      expect((await receipts()).hashes).toEqual(hashes)
    }
  }
  test.info().annotations.push({
    type: withDepth ? 'cold-fit-depth' : 'cold-fit',
    description: JSON.stringify({
      requestMs,
      fenceMs,
      firstMs,
      nativeMs,
      controlMs,
      ready,
      jobs,
      noFit,
      usableMs: handoff.usable && handoff.usable - started,
      hashes,
      restoredRequestToFenceMs,
      meanError,
      worker,
    }),
  })
  expect(jobs.request).toBe(ready.request)
  expect(await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)).toEqual(saved)
}

test(
  'eight masks: unpredicted eye changes and rapid reversals preserve each edit and restore the original stack',
  foregroundTest(
    'Measure real pointer clicks, lookahead cancellation and visible animation frames.',
  ),
  async ({ irodori }, info) => checkEyes(irodori, info),
)

test.describe(() => {
  test.use({ hdrDisplay: true })
  test(
    'eight masks: physical monitor eye changes and rapid reversals',
    foregroundTest('Observe the actual monitor profile without Chromium forced sRGB.'),
    async ({ irodori }, info) => checkEyes(irodori, info),
  )
})

async function checkEyes(irodori: DesktopSession, info: TestInfo) {
  test.setTimeout(180000)
  const { app, page } = irodori
  const { raw, saved } = await prepareEightMasks(irodori, false)
  const viewport = page.getByTestId('preview-viewport')
  const [panels, bars] = await viewport.evaluate((c) => [
    innerWidth - c.clientWidth,
    innerHeight - c.clientHeight,
  ])
  await setEditorContentSize(app, page, panels + 1142, bars + 647)
  await page.getByRole('button', { name: `Select ${raw.filename}`, exact: true }).click()
  const main = page.getByTestId('main-preview')
  const forcedSrgb =
    process.platform === 'darwin' &&
    (await app.evaluate(
      ({ app }) => app.commandLine.getSwitchValue('force-color-profile') === 'srgb',
    ))
  const settle = async (revision: number) => {
    await expect(main).toHaveAttribute('data-presented-settings-revision', String(revision), {
      timeout: 60000,
    })
    await expect(main).toHaveAttribute('data-editing', 'ready')
    await expect(main).toHaveAttribute('data-quality', 'normal')
    // After an HDR window closes, macOS can still report P3 for the first
    // SDR draw. Wait for Playwright's requested profile AND its redraw
    // before measuring, not just a generation that happens to match now.
    await expect
      .poll(
        () =>
          main.evaluate(
            async (canvas, { revision, forcedSrgb }) => {
              const target = await window.irodori.getDisplayState()
              const d = canvas.dataset
              return {
                mode: target.mode,
                profile: forcedSrgb ? target.colorSpace : 'monitor',
                revision: d.presentedSettingsRevision === String(revision),
                generation: d.targetGeneration === String(target.generation),
                complete: d.completedEditSerial === d.requestedSerial,
                quality: d.quality,
                visibility: getComputedStyle(canvas).visibility,
              }
            },
            { revision, forcedSrgb },
          ),
        { timeout: 20000, intervals: [100] },
      )
      .toEqual({
        mode: 'sdr',
        profile: forcedSrgb ? 'srgb' : 'monitor',
        revision: true,
        generation: true,
        complete: true,
        quality: 'normal',
        visibility: 'visible',
      })
    return main.evaluate((c) => ({
      key: c.dataset.maskedTextureKey,
      readyAt: Number(c.dataset.nativeEditingReadyAt),
      generation: c.dataset.targetGeneration,
    }))
  }
  const initial = await settle(saved.revision)
  expect(initial.key).toMatch(/^[a-f0-9]{64}$/)
  await navigateInspector(page, 'Masks')
  const overlay = page.getByRole('checkbox', { name: 'Show overlay', exact: true })
  if (await overlay.isChecked()) await overlay.uncheck()

  // Alternate one pair, then visit unseen combinations. Don't wait for
  // prediction or for every superseded native job to complete.
  const order = [
    { layer: 4 },
    { layer: 4 },
    { layer: 4 },
    { layer: 4, wait: true },
    { layer: 8 },
    { layer: 6, wait: true },
    { layer: 6 },
    { layer: 8, wait: true },
    { layer: 2, wait: true },
    { layer: 2, wait: true },
  ]
  const disabled = new Set<number>()
  const samples = []
  for (const [i, { layer, wait }] of order.entries()) {
    const revision = saved.revision + i + 1
    const enable = disabled.has(layer)
    const name = `${enable ? 'Enable' : 'Disable'} Detail ${layer}`
    const eye = page.getByRole('button', { name, exact: true })
    await expect(eye).toBeEnabled()
    const observer = await eye.evaluateHandle((button, revision) => {
      const result = new Promise<{
        start: number
        savedMs?: number
        visibleMs: number
        hiddenFrames: number
        source?: string
        photoId?: string
        generation?: string
      }>((resolve) => {
        button.addEventListener(
          'click',
          () => {
            const start = performance.now()
            let savedMs: number | undefined,
              hiddenFrames = 0
            const stop = window.irodori.onLibraryEvent((event) => {
              if (event.editsChanged?.revision === revision) savedMs = performance.now() - start
            })
            const tick = () => {
              const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')!
              const native = document.querySelector<HTMLElement>('[data-testid="main-preview"]')!
              const retained = document.querySelector<HTMLElement>(
                '[data-testid="retained-preview"]',
              )!
              const visible = (el: HTMLElement) => getComputedStyle(el).visibility === 'visible'
              const match = visible(quick) && quick.dataset.revision === String(revision)
              if (![quick, native, retained].some(visible)) hiddenFrames++
              const visibleMs = performance.now() - start
              if (
                match ||
                native.dataset.presentedSettingsRevision === String(revision) ||
                visibleMs > 30000
              ) {
                stop()
                resolve({
                  start,
                  savedMs,
                  visibleMs,
                  hiddenFrames,
                  source: match ? quick.dataset.cache : undefined,
                  photoId: quick.dataset.photoId,
                  generation: quick.dataset.targetGeneration,
                })
              } else requestAnimationFrame(tick)
            }
            requestAnimationFrame(tick)
          },
          { capture: true, once: true },
        )
      })
      return { result }
    }, revision)
    await eye.click()
    const sample = await observer.evaluate((o) => o.result)
    await observer.dispose()
    expect(sample.photoId).toBe(raw.id)
    expect(sample.generation).toBe(initial.generation)
    expect(
      sample.source,
      JSON.stringify({ layer, revision, sample, previous: samples }),
    ).toBeTruthy()
    if (enable) disabled.delete(layer)
    else disabled.add(layer)
    const native = wait ? await settle(revision) : null
    if (native) {
      expect(native.key).toMatch(/^[a-f0-9]{64}$/)
      if (disabled.size) expect(native.key).not.toBe(initial.key)
      else expect(native.key).toBe(initial.key)
    }
    samples.push({
      layer,
      revision,
      ...sample,
      nativeMs: native && native.readyAt - sample.start,
      disabled: [...disabled],
    })
  }
  info.annotations.push({ type: 'mask-visibility', description: JSON.stringify(samples) })
  expect(samples.map((s) => s.hiddenFrames)).toEqual(order.map(() => 0))
  const history = await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)
  expect(history.revision).toBe(saved.revision + order.length)
  expect(history.settings).toEqual(saved.settings)
  expect(history.snapshots).toHaveLength(saved.snapshots.length + order.length)
  for (const [i, sample] of samples.entries()) {
    const stack = history.snapshots[saved.snapshots.length + i].settings.maskStack
    expect(
      stack
        .filter((m) => !m.enabled)
        .map((m) => m.name)
        .sort(),
    ).toEqual(sample.disabled.map((layer) => `Detail ${layer}`).sort())
  }
}

test('a first unpredicted Texture eye change gets an edited Fit and histogram from the prepared parent', async ({
  irodori,
}, info) => {
  test.setTimeout(90000)
  const { app, page } = irodori
  await requireEditorPreviewFeature(page, 'presentation-cache')
  await page.evaluate(async () => {
    await window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 })
    await window.irodori.setPreviewPreference('sdr')
  })
  await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false, 'renderer')
  const raw = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
  const canvas = page.getByTestId('main-preview')
  await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
  await page.evaluate(async (id) => {
    const ids = [crypto.randomUUID(), crypto.randomUUID()]
    await window.irodori.mutateMasks(id, 0, {
      operations: ids.flatMap((id, i) => [
        { kind: 'create' as const, id, name: `Texture ${i + 1}` },
        {
          kind: 'stroke' as const,
          id,
          stroke: {
            mode: 'add' as const,
            radius: 0.25,
            feather: 0.4,
            points: [
              { x: 0.1, y: 0.3 + i * 0.25 },
              { x: 0.8, y: 0.6 },
            ],
          },
        },
        {
          kind: 'update' as const,
          id,
          texture: i ? -25 : -23,
          light: { exposureEv: i ? 1.5 : 0.1 },
        },
      ]),
    })
  }, raw.id)
  await expect(canvas).toHaveAttribute('data-presented-settings-revision', '1', { timeout: 30000 })
  await expect(page.locator('[data-samples="65536"]')).toHaveAttribute('data-pending', 'false')
  const oldGraph = await page
    .getByLabel('Histogram tonal value')
    .locator('path')
    .first()
    .getAttribute('d')
  const previous = await canvas.getAttribute('data-masked-texture-key')
  const disable = async (window: DesktopSession['page']) => {
    await navigateInspector(window, 'Masks')
    // Click a different eye from the selected mask, without waiting for prediction.
    const overlay = window.getByRole('checkbox', { name: 'Show overlay', exact: true })
    if (await overlay.isChecked()) await overlay.uncheck()
    const eye = window.getByRole('button', { name: 'Disable Texture 2', exact: true })
    await expect(eye).toBeEnabled()
    return eye.evaluate((element) => {
      const start = performance.now()
      ;(element as HTMLButtonElement).click()
      return start
    })
  }
  const started = await disable(page)
  const early = page.getByTestId('edited-view')
  await expect(early).toHaveAttribute('data-revision', '2', { timeout: 10000 })
  await expect(early).toBeVisible()
  await expect(early).toHaveAttribute('data-cache', 'interactive-fit')
  const fenceMs = (await early.evaluate((c) => Number(c.dataset.fencedAt))) - started
  await expect(page.locator('[data-preview-samples]')).toHaveAttribute(
    'data-preview-samples',
    '65536',
  )
  await expect(
    page.getByLabel('Histogram tonal value').locator('path').first(),
  ).not.toHaveAttribute('d', oldGraph!)
  await expect(page.getByTestId('preview-resolution')).toHaveText('Loading full detail…')
  await expect(canvas).toHaveAttribute('data-presented-settings-revision', '2', { timeout: 30000 })
  await expect(canvas).not.toHaveAttribute('data-masked-texture-key', previous!)
  await expect(early).toBeHidden()
  await expect(page.locator('[data-preview-samples]')).toHaveCount(0)
  const readyMs = (await canvas.evaluate((c) => Number(c.dataset.nativeEditingReadyAt))) - started
  expect(fenceMs).toBeLessThan(readyMs)
  let controlMs: number | undefined
  if (testUiMode() === 'foreground') {
    const key = await canvas.getAttribute('data-masked-texture-key')
    await activateButton(page.getByRole('button', { name: 'Enable Texture 2', exact: true }))
    await expect(canvas).toHaveAttribute('data-presented-settings-revision', '3', {
      timeout: 30000,
    })
    await navigateInspector(page, 'Light')
    const control = await irodori.restart(true)
    const main = control.page.getByTestId('main-preview')
    await expect(main).toHaveAttribute('data-presented-settings-revision', '3', { timeout: 30000 })
    await expect(main).toHaveAttribute('data-masked-texture-key', previous!)
    await omitFitHint(control.app, raw.id)
    const start = await disable(control.page)
    await expect(main).toHaveAttribute('data-presented-settings-revision', '4', { timeout: 30000 })
    controlMs = (await main.evaluate((c) => Number(c.dataset.nativeEditingReadyAt))) - start
    await expect(main).toHaveAttribute('data-masked-texture-key', key!)
    await expect(control.page.getByTestId('edited-view')).not.toHaveAttribute('data-revision', '4')
    expect(fenceMs).toBeLessThan(controlMs)
  }
  info.annotations.push({
    type: 'first-texture-edit',
    description: JSON.stringify({ fenceMs, readyMs, controlMs }),
  })
})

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
        (await readdir(directory).catch(() => [])).filter(
          (f) => f.startsWith(raw.id) && f.endsWith('.rgba16'),
        ).length,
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
  if (visible) {
    await expect(page.getByTestId('edited-view')).toHaveAttribute('data-revision', '3')
    await expect(page.locator('[data-preview-samples]')).toHaveAttribute(
      'data-preview-samples',
      '65536',
    )
  }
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
  await expect(page.locator('[data-preview-samples]')).toHaveAttribute(
    'data-preview-samples',
    '65536',
  )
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
      // An external Undo briefly clears confirmation. Hold the real refresh
      // so an already completed eye cannot reappear as a new pending intent.
      const gate = await restarted.app.evaluateHandle(({ ipcMain }, photoId) => {
        type Handler = (...args: unknown[]) => unknown
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
          ._invokeHandlers
        const get = handlers.get('edits:get')!
        let held = false,
          release!: () => void
        const wait = new Promise<void>((resolve) => {
          release = resolve
        })
        handlers.set('edits:get', async (...args) => {
          if (args[1] === photoId) {
            held = true
            await wait
          }
          return get(...args)
        })
        return {
          held: () => held,
          close: () => {
            handlers.set('edits:get', get)
            release()
          },
        }
      }, raw.id)
      try {
        await page.evaluate((id) => window.irodori.undoEdit(id, 4), raw.id)
        await expect.poll(() => gate.evaluate((control) => control.held())).toBe(true)
        await expect(
          page.getByRole('button', { name: 'Disable Saved protected gradient', exact: true }),
        ).toBeDisabled()
        await expect(page.getByTestId('main-preview')).toBeVisible()
        await expect(page.getByTestId('edited-view')).toBeHidden()
      } finally {
        await gate.evaluate((control) => control.close())
        await gate.dispose()
      }
      await settled(5, 1)
      await page.evaluate((id) => window.irodori.redoEdit(id, 5), raw.id)
      await settled(6, 1)
      expect((await page.evaluate((id) => window.irodori.getEdits(id), raw.id)).settings).toEqual(
        saved.settings,
      )
    }
  })
}

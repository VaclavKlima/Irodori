import { registeredFixtureSource } from './folder-storage.helpers'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { test, expect, type DesktopSession } from './electron.fixture'
import { foregroundTest } from './foreground'
import { focusPreviewWindow } from './preview-pan.helpers'
import { startSpatialDiagnostics } from './editor-spatial-responsiveness.helpers'
import { importPhotos } from './import.helpers'
import { activateButton } from './button.helpers'
import { measureMaskedExposure } from './masked-exposure.helpers'
import { measureLocalControl } from './masked-controls.helpers'
import { photoVisibility } from './photo-feedback.helpers'
import { maskDetailTab } from './mask-panel.helpers'
import { navigateInspector } from './inspector.helpers'
import {
  navigationReady,
  navigationObserver,
  distribution,
  coverageRequestWitness,
  displayedPixels,
} from './masked-navigation-native.helpers'
import type { DisplayPreview } from '../src/shared/contracts'

const raw =
  process.env.IRODORI_RAW_TILE_PROBE === '1' && process.env.IRODORI_LIVE_A900 === '1'
    ? 'assets/tests/images/raw/sony-dslr-a900/_DSC7969.ARW'
    : 'tests/fixtures/sony-zv1.ARW'
const bird =
  'assets/tests/images/raster/wikimedia/flamingo-reflection/originals/Flamant_rose_Salines_de_Thyna.jpg'
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const masked = ['raw-range', 'bird-texture-0', 'bird-texture-25'] as const
const fitSize = { width: 1440, height: 900, console: false }

async function prepareFixture(
  { app, page }: DesktopSession,
  configuration:
    (typeof masked)[number] | 'bird-no-masks' | 'raw-bare' | 'raw-ordered' | 'raw-prepared',
  size: typeof fitSize,
) {
  const source = configuration.startsWith('raw-') ? raw : bird
  const roots =
    configuration === 'raw-prepared' || configuration === 'raw-ordered'
      ? Number(process.env.IRODORI_LIVE_ROOTS ?? 4)
      : 4
  expect([1, 4, 6, 12]).toContain(roots)
  if (source.includes('sony-dslr-a900'))
    await page.evaluate(() =>
      window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 }),
    )
  const sourceSha256 = sha(await readFile(source))
  const native = await app.browserWindow(page)
  await native.evaluate((window, size) => {
    window.unmaximize()
    window.setContentSize(size.width, size.height)
  }, size)
  await expect
    .poll(() => page.evaluate(() => [innerWidth, innerHeight]))
    .toEqual([size.width, size.height])
  const toggle = page.getByTestId('console-toggle')
  if (((await toggle.getAttribute('aria-expanded')) === 'true') !== size.console)
    await activateButton(toggle)
  await expect(toggle).toHaveAttribute('aria-expanded', String(size.console))
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  await importPhotos(app, page, [source], false, 'renderer')
  const photo = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
  expect(photo.sourceSha256).toBe(sourceSha256)
  let model: unknown = null
  const root = randomUUID()
  if (configuration === 'raw-range') {
    await page.evaluate(
      ({ photoId, root }) =>
        window.irodori.mutateMasks(photoId, 0, {
          operations: [
            {
              kind: 'create',
              id: root,
              name: 'Prepared navigation coverage',
              range: { version: 1, kind: 'luminance', lower: 10, upper: null, softness: 25 },
            },
            {
              kind: 'update',
              id: root,
              edge: { featherPx: 3 },
              light: { exposureEv: 0.5 },
              color: { temperature: 8, saturation: 5 },
            },
          ],
        }),
      { photoId: photo.id, root },
    )
  } else if (configuration === 'raw-ordered' || configuration === 'raw-prepared') {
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
      { photoId: photo.id, prepared: configuration === 'raw-prepared', roots },
    )
  } else if (configuration !== 'bird-no-masks' && configuration !== 'raw-bare') {
    model = await page.evaluate(async (photoId) => {
      const context = await window.irodori.getObjectSelectionContext(photoId, 0)
      const proposal = await window.irodori.createObjectSelection({
        photoId,
        expectedRevision: 0,
        gridIdentity: context.gridIdentity,
        prompts: {
          positivePoints: [
            [0.43, 0.46],
            [0.72, 0.1],
            [0.435, 0.7],
          ],
          negativePoints: [
            [0.18, 0.22],
            [0.2, 0.8],
          ],
        },
      })
      await window.irodori.acceptObjectSelection({
        photoId,
        expectedRevision: 0,
        proposalId: proposal.id,
      })
      return {
        identity: proposal.modelIdentity,
        base: proposal.mask.base,
        id: proposal.mask.id,
      }
    }, photo.id)
    const selection = model as { id: string; identity: string; base: { hash: string } }
    expect(selection.identity).toBe('sam2.1-hiera-tiny-f32-labels-v1')
    expect(selection.base.hash).toMatch(/^[a-f0-9]{64}$/)
    await page.evaluate(
      async ({ photoId, selected, root, texture }) => {
        const range = crypto.randomUUID(),
          brush = crypto.randomUUID(),
          componentId = crypto.randomUUID()
        await window.irodori.mutateMasks(photoId, 1, {
          operations: [
            {
              kind: 'stroke',
              id: selected,
              strokeTarget: 'primary',
              stroke: {
                mode: 'add',
                radius: 0.005,
                feather: 0.3,
                points: [
                  { x: 0.374, y: 0.635 },
                  { x: 0.356, y: 0.805 },
                ],
              },
            },
            {
              kind: 'stroke',
              id: selected,
              strokeTarget: 'primary',
              stroke: {
                mode: 'add',
                radius: 0.005,
                feather: 0.3,
                points: [
                  { x: 0.438, y: 0.635 },
                  { x: 0.427, y: 0.805 },
                ],
              },
            },
            {
              kind: 'update',
              id: selected,
              edge: { featherPx: 3 },
              texture,
              light: { contrast: 10 },
              color: { saturation: 9 },
            },
            {
              kind: 'create',
              id: range,
              name: 'Water luminance',
              range: { version: 1, kind: 'luminance', lower: 10, upper: 80, softness: 25 },
            },
            { kind: 'update', id: range, light: { exposureEv: -0.1 } },
            {
              kind: 'create',
              id: root,
              name: 'Protected gradient',
              gradient: {
                kind: 'linear',
                start: { x: 0.15, y: 0.2 },
                end: { x: 0.85, y: 0.8 },
              },
            },
            {
              kind: 'component-add',
              id: root,
              componentId,
              name: 'Radial protection',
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
            { kind: 'update', id: root, light: { exposureEv: 0.2 } },
            { kind: 'create', id: brush, name: 'Brush coverage' },
            {
              kind: 'stroke',
              id: brush,
              stroke: {
                mode: 'add',
                radius: 0.04,
                feather: 0.5,
                points: [
                  { x: 0.2, y: 0.5 },
                  { x: 0.4, y: 0.6 },
                ],
              },
            },
            { kind: 'update', id: brush, color: { saturation: 5 } },
          ],
        })
      },
      {
        photoId: photo.id,
        selected: selection.id,
        root,
        texture: configuration === 'bird-texture-25' ? 25 : 0,
      },
    )
  }
  const bare = configuration === 'bird-no-masks' || configuration === 'raw-bare'
  const revision = bare ? 0 : source === raw ? 1 : 2
  await navigationReady(page, photo.id, revision)
  const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
  expect(history.revision).toBe(revision)
  expect(history.settings.maskStack).toHaveLength(
    bare ? 0 : configuration === 'raw-range' ? 1 : roots,
  )
  return { source, sourceSha256, photo, root, model, revision, history }
}

// Diagnostic renderer only: change exactly one expression in the tile
// module supplied to WebGPU. Neither variant is an acceptance run.
if (process.env.IRODORI_TILE_DIAGNOSTIC === '1') {
  for (const display of [true, false]) {
    test(`ordinary Metal tile diagnostic: display ${display ? 'on' : 'off'}`, async ({
      irodori,
    }, info) => {
      test.setTimeout(120000)
      const { page } = irodori
      const modules = await page.evaluateHandle((display) => {
        const create = GPUDevice.prototype.createShaderModule
        let count = 0
        GPUDevice.prototype.createShaderModule = function (spec) {
          const output = 'let result=vec4f(outputRgb(rgb),pixel.a);'
          if (spec.code.includes('fn renderTile(') && spec.code.includes(output)) {
            count++
            if (!display)
              spec = { ...spec, code: spec.code.replace(output, 'let result=vec4f(rgb,pixel.a);') }
          }
          return create.call(this, spec)
        }
        return {
          count: () => count,
          close: () => {
            GPUDevice.prototype.createShaderModule = create
          },
        }
      }, display)
      try {
        await prepareFixture(irodori, 'raw-range', fitSize)
        await navigateInspector(page, 'Light')
        const main = page.getByTestId('main-preview')
        await expect(main).toHaveAttribute('data-gpu-timings', 'available')
        const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
        const result = await slider.evaluate(async (element) => {
          const range = element as HTMLInputElement
          const c = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
          const adapter = c.getContext('webgpu')!.getConfiguration()!.device.adapterInfo
          const samples = []
          const frame = () => new Promise(requestAnimationFrame)
          for (let index = 0; index < 16; index++) {
            const value = (index + 1) / 10
            const start = performance.now()
            const old = c.dataset.gpuFrameTimings
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
              range,
              String(value),
            )
            range.dispatchEvent(new Event('input', { bubbles: true }))
            let observed: number | undefined
            for (;;) {
              await frame()
              if (performance.now() - start > 5000)
                throw Error(`Missing query ${index}: ${c.dataset.gpuFrameTimings}`)
              if (
                Number(c.dataset.exposure) !== value ||
                c.dataset.completedEditSerial !== c.dataset.requestedSerial
              )
                continue
              observed ??= performance.now() - start
              const query = JSON.parse(c.dataset.gpuFrameTimings ?? 'null')
              if (
                old === c.dataset.gpuFrameTimings ||
                !query?.complete ||
                !query.imagePresented ||
                !query.jobs ||
                String(query.inputSerial) !== c.dataset.completedEditSerial
              )
                continue
              const { tileGpuMs, statusMapMs, blitGpuMs, offscreenGpuMs, jobs, texels, sourceMip } =
                query
              const host = JSON.parse(c.dataset.frameTimings ?? '{}')
              // Keep the graph's separate publication time; never add a
              // host map wait to overlapping GPU timestamps.
              let graphMs: number | null = null
              while (performance.now() - start < 500) {
                const plot = document.querySelector<SVGSVGElement>('#histogram svg[role="slider"]')
                if (
                  plot?.dataset.curveEditSerial === String(query.inputSerial) &&
                  plot.querySelectorAll('path[d]').length === 3
                ) {
                  graphMs = performance.now() - start
                  break
                }
                await frame()
              }
              samples.push({
                value,
                observed,
                graphMs,
                tileGpuMs,
                statusMapMs,
                blitGpuMs,
                offscreenGpuMs,
                jobs,
                texels,
                sourceMip,
                host,
              })
              break
            }
          }
          range.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
          return {
            samples,
            adapter: [adapter.vendor, adapter.architecture],
            width: c.width,
            height: c.height,
            dpr: devicePixelRatio,
          }
        })
        const count = await modules.evaluate((m) => m.count())
        expect(count).toBeGreaterThan(0)
        expect(new Set(result.samples.map((s) => s.texels)).size).toBe(1)
        info.annotations.push({
          type: 'tile-diagnostic',
          description: JSON.stringify({ display, count, ...result }),
        })
      } finally {
        await modules.evaluate((m) => m.close())
      }
    })
  }
}

if (process.env.IRODORI_RAW_TILE_PROBE === '1') {
  for (const kind of ['bare', 'range', 'ordered', 'prepared'] as const) {
    test(
      `Sony tile comparison: ${kind}`,
      foregroundTest(
        'Compare settled RAW tile passes and real pointer reversals at both cadences.',
      ),
      async ({ irodori }, info) => {
        test.setTimeout(240000)
        const { page } = irodori
        const { photo, sourceSha256 } = await prepareFixture(irodori, `raw-${kind}`, fitSize)
        const cadences =
          process.env.IRODORI_REVERSE_CADENCE === '1' ? ([120, 60] as const) : ([60, 120] as const)
        const temperature = kind === 'prepared' && process.env.IRODORI_RAW_TEMPERATURE === '1'
        for (const hz of cadences) {
          const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
          const result = await measureMaskedExposure(
            irodori,
            history,
            kind === 'prepared' ? 'prepared' : false,
            hz,
            temperature,
          )
          const graph = page.locator(
            '#histogram svg[role="slider"][data-animating="false"] path[d]',
          )
          await expect(graph).toHaveCount(3)
          const histogram = sha(
            Buffer.from(
              await graph.evaluateAll((paths) => paths.map((p) => p.getAttribute('d')).join(';')),
            ),
          )
          info.annotations.push({
            type: temperature ? 'masked-temperature' : 'masked-exposure',
            description: JSON.stringify({
              id: `${kind}-${hz}`,
              kind,
              hz,
              histogram,
              sourceSha256,
              roots: history.settings.maskStack.length,
              ...result,
            }),
          })
          for (const d of result.drags) expect.soft(d.staleFrames).toBe(0)
        }
      },
    )
  }
}

for (const [id, configuration] of [
  ['A', 'bird-no-masks'],
  ['B', 'bird-texture-0'],
  ['C', 'bird-texture-25'],
  ['D', 'raw-range'],
] as const) {
  test(
    `masked Exposure ${id} ${configuration} at warm Fit`,
    foregroundTest('Measures trusted slider drags and foreground GPU presentation at Fit.'),
    async ({ irodori }, info) => {
      test.setTimeout(180000)
      const { history, sourceSha256 } = await prepareFixture(irodori, configuration, fitSize)
      const result = await measureMaskedExposure(
        irodori,
        history,
        configuration === 'bird-texture-25',
      )
      info.annotations.push({
        type: 'masked-exposure',
        description: JSON.stringify({ id, configuration, sourceSha256, ...result }),
      })
      for (const drag of result.drags) expect.soft(drag.staleFrames).toBe(0)
      if (id === 'C') {
        for (const drag of result.drags) {
          expect(
            drag.observed,
            'Texture must produce visible, completed Exposure feedback',
          ).toBeGreaterThan(0)
          expect.soft(drag.updatesPerSecond).toBeGreaterThanOrEqual(20)
          expect.soft(drag.longestSilenceMs).toBeLessThanOrEqual(100)
        }
      }
    },
  )
}

test('photo observer sees a hidden ancestor, replaced surface and stale source', async ({
  irodori: { page },
}) => {
  const visibility = await page.evaluateHandle(photoVisibility)
  const readings = await visibility.evaluate(async (v) => {
    const parent = document.createElement('div')
    const surface = document.createElement('canvas')
    surface.dataset.testid = 'main-preview'
    surface.dataset.src = 'irodori-photo://library/a/full/1'
    parent.append(surface)
    document.body.append(parent)
    const next = async () => {
      await new Promise(requestAnimationFrame)
      return v.sample(parent, 'a')
    }
    try {
      const start = await next()
      parent.style.opacity = '0'
      const hidden = [await next(), await next()]
      parent.style.opacity = '1'
      const swap = surface.cloneNode() as HTMLCanvasElement
      surface.replaceWith(swap)
      swap.dataset.testid = 'bitmap-handoff'
      const held = await next()
      swap.dataset.src = 'irodori-photo://library/b/full/2'
      return [start, ...hidden, held, await next()]
    } finally {
      parent.remove()
    }
  })
  await visibility.dispose()
  expect(readings).toEqual(['main', 'blank', 'blank', 'held', 'stale'])
})

test(
  'an immediate release after reversing Exposure keeps the last fenced raster visible',
  foregroundTest('Hold the first GL fence across trusted pointer-up and inspect the real handoff.'),
  async ({ irodori }) => {
    test.setTimeout(120000)
    const { page, app } = irodori
    const { photo, history } = await prepareFixture(irodori, 'bird-texture-25', fitSize)
    const canvas = page.getByTestId('main-preview')
    const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
    await focusPreviewWindow(app, page)
    await slider.scrollIntoViewIfNeeded()
    const initial = await displayedPixels(canvas)
    const box = (await slider.boundingBox())!
    const y = box.y + box.height / 2
    const hold = await canvas.evaluateHandle((c) => {
      const gl = (c as HTMLCanvasElement).getContext('webgl2')!
      const wait = gl.clientWaitSync
      gl.clientWaitSync = () => gl.TIMEOUT_EXPIRED
      return () => {
        gl.clientWaitSync = wait
      }
    })
    try {
      await page.mouse.move(box.x + box.width / 2, y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.7, y)
      await expect(canvas).toHaveAttribute('data-texture-draft', /.+/)
      const positive = await displayedPixels(canvas)
      await page.mouse.move(box.x + box.width * 0.3, y)
      const ev = Number(await slider.inputValue())
      expect(ev).toBeLessThan(0)
      await page.mouse.up()
      const handoff = page.getByTestId('bitmap-handoff')
      await expect(handoff).toBeVisible()
      expect(JSON.parse((await handoff.getAttribute('data-texture-draft'))!).exposure).toBe(ev)
      const final = await displayedPixels(handoff)
      expect(final).not.toBe(positive)
      expect(final).not.toBe(initial)
      await hold.evaluate((resume) => resume())
      await page.evaluate(() => new Promise(requestAnimationFrame))
      expect(await displayedPixels(handoff)).toBe(final)
      const saved = await page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
      expect(saved.cursor).toBe(history.cursor + 1)
      expect(saved.settings).toEqual({ ...history.settings, exposureEv: ev })
      await navigationReady(page, photo.id, saved.revision)
      await expect(handoff).toHaveCount(0)
      await expect(canvas).not.toHaveAttribute('data-texture-draft', /.+/)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await navigationReady(page, photo.id, saved.revision + 1)
      expect(await displayedPixels(canvas)).toBe(initial)
    } finally {
      await hold.evaluate((resume) => resume())
      await hold.dispose()
    }
  },
)

test(
  'Texture draft yields to cancellation, shared API edits and Undo during refinement',
  foregroundTest('Deliver real pointer input and interrupt a visible raster comparison.'),
  async ({ irodori }) => {
    test.setTimeout(120000)
    const { page, app } = irodori
    const { photo, history } = await prepareFixture(irodori, 'bird-texture-25', fitSize)
    const read = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
    const canvas = page.getByTestId('main-preview')
    const original = await displayedPixels(canvas)
    const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
    await focusPreviewWindow(app, page)
    const move = async () => {
      await slider.scrollIntoViewIfNeeded()
      const box = (await slider.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.62, box.y + box.height / 2, { steps: 6 })
      await expect(canvas).toHaveAttribute('data-gesturing', 'true')
    }
    const restored = async (revision: number) => {
      await navigationReady(page, photo.id, revision)
      expect((await read()).settings).toEqual(history.settings)
      expect(await displayedPixels(canvas)).toBe(original)
      await expect(canvas).not.toHaveAttribute('data-texture-draft', /.+/)
    }
    await move()
    await expect(canvas).toHaveAttribute('data-texture-draft', /.+/)
    expect(await displayedPixels(canvas)).not.toBe(original)
    expect((await read()).revision).toBe(history.revision)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await restored(history.revision)
    // Same revision-bound application operation as a Console adjustment.
    await move()
    const external = await page.evaluate(
      ({ photoId, revision }) => window.irodori.updateEdits(photoId, { contrast: 14 }, revision),
      { photoId: photo.id, revision: history.revision },
    )
    await expect(slider).toHaveValue('0')
    await page.mouse.up()
    await navigationReady(page, photo.id, external.revision)
    const accepted = await read()
    expect(accepted.cursor).toBe(history.cursor + 1)
    expect(accepted.settings).toEqual({ ...history.settings, contrast: 14 })
    expect(await displayedPixels(canvas)).not.toBe(original)
    await page.evaluate(({ photoId, revision }) => window.irodori.undoEdit(photoId, revision), {
      photoId: photo.id,
      revision: external.revision,
    })
    await restored(external.revision + 1)
    await move()
    await page.mouse.up()
    await expect.poll(async () => (await read()).revision).toBe(external.revision + 2)
    await expect(page.getByTestId('preview-viewport')).not.toHaveAttribute(
      'data-resolution',
      'full',
    )
    await page.evaluate(({ photoId, revision }) => window.irodori.undoEdit(photoId, revision), {
      photoId: photo.id,
      revision: external.revision + 2,
    })
    await restored(external.revision + 3)
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'], false, 'renderer')
    const select = (name: string) =>
      page.getByRole('button', { name: `Select ${name}`, exact: true })
    await activateButton(select(photo.filename))
    await restored(external.revision + 3)
    await move()
    await page.mouse.up()
    await expect.poll(async () => (await read()).revision).toBe(external.revision + 4)
    await activateButton(select('alpine-lake.jpg'))
    await expect(canvas).toHaveAttribute('aria-label', 'alpine-lake.jpg')
    await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
    await expect(canvas).not.toHaveAttribute('data-texture-draft', /.+/)
    await expect(canvas).not.toHaveAttribute('data-prepared-mask-key', /.+/)
    await activateButton(select(photo.filename))
    await navigationReady(page, photo.id, external.revision + 4)
    expect(await displayedPixels(canvas)).not.toBe(original)
    await page.evaluate(({ photoId, revision }) => window.irodori.undoEdit(photoId, revision), {
      photoId: photo.id,
      revision: external.revision + 4,
    })
    await restored(external.revision + 5)
  },
)

for (const variant of ['active', 'neutral', 'ordered'] as const)
  test(
    `local controls at warm Fit on a generated base with 1, 4, 8 and 16 roots: ${variant}`,
    foregroundTest('Measures trusted local slider input through completed visible WebGL draws.'),
    async ({ irodori }, info) => {
      test.setTimeout(300000)
      const { page } = irodori
      const { photo, model, history } = await prepareFixture(irodori, 'bird-texture-0', fitSize)
      const id = (model as { id: string }).id
      const other = history.settings.maskStack.filter((m) => m.id !== id)
      await navigateInspector(page, 'Masks')
      await activateButton(page.locator(`[data-mask-id="${id}"] [data-mask-select]`))
      await maskDetailTab(page, 'Adjustments')
      const overlay = page.getByRole('checkbox', { name: 'Show overlay' })
      if (await overlay.isChecked()) await overlay.uncheck()
      for (const count of [1, 4, 8, 16]) {
        const state = await page.evaluate(
          async ({ photoId, id, remove, count, variant }) => {
            const { revision, settings } = await window.irodori.getEdits(photoId)
            const add = Math.max(0, count - settings.maskStack.length)
            return window.irodori.mutateMasks(photoId, revision, {
              operations: [
                ...remove.map((id) => ({ kind: 'delete' as const, id })),
                {
                  kind: 'update',
                  id,
                  light: { exposureEv: 0, contrast: variant === 'neutral' ? 0 : 10 },
                  color: { saturation: 0 },
                  texture: variant === 'ordered' ? 25 : 0,
                },
                ...Array.from({ length: add }, (_, i) => {
                  const next = crypto.randomUUID()
                  return [
                    {
                      kind: 'create' as const,
                      id: next,
                      name: `Gradient ${count}-${i}`,
                      gradient: {
                        kind: 'linear' as const,
                        start: { x: 0.1, y: 0.1 + i * 0.04 },
                        end: { x: 0.8, y: 0.9 },
                      },
                    },
                    { kind: 'update' as const, id: next, light: { contrast: 2 } },
                  ]
                }).flat(),
              ],
            })
          },
          {
            photoId: photo.id,
            id,
            remove: count === 1 ? other.map((m) => m.id) : [],
            count,
            variant,
          },
        )
        await navigationReady(page, photo.id, state.revision)
        expect(state.settings.maskStack).toHaveLength(count)
        await activateButton(page.locator(`[data-mask-id="${id}"] [data-mask-select]`))
        await maskDetailTab(page, 'Adjustments')
        for (const name of ['Exposure', 'Saturation'] as const) {
          if (name === 'Saturation') {
            const color = page
              .getByTestId('masks-panel')
              .getByRole('button', { name: 'Color', exact: true })
            if ((await color.getAttribute('aria-expanded')) === 'false') await activateButton(color)
          }
          const result = await measureLocalControl(irodori, photo.id, id, name, true)
          info.annotations.push({
            type: 'local-control',
            description: JSON.stringify({ count, variant, ...result }),
          })
        }
      }
    },
  )

test(
  'local Texture amount at warm Fit with ordered masks',
  foregroundTest('Measure trusted Texture changes separately from global Exposure.'),
  async ({ irodori }, info) => {
    test.setTimeout(120000)
    const { page } = irodori
    const { photo, model } = await prepareFixture(irodori, 'bird-texture-25', fitSize)
    const id = (model as { id: string }).id
    await navigateInspector(page, 'Masks')
    await activateButton(page.locator(`[data-mask-id="${id}"] [data-mask-select]`))
    await maskDetailTab(page, 'Adjustments')
    const result = await measureLocalControl(irodori, photo.id, id, 'Texture', true)
    info.annotations.push({
      type: 'local-control',
      description: JSON.stringify({ count: 4, ...result }),
    })
  },
)

test(
  'ordered local controls before and after the Texture root',
  foregroundTest('Compare trusted controls through the ordered raster handoff.'),
  async ({ irodori }, info) => {
    test.setTimeout(180000)
    const { page } = irodori
    const { photo, model, history } = await prepareFixture(irodori, 'bird-texture-25', fitSize)
    const id = (model as { id: string }).id
    const rest = history.settings.maskStack.map((m) => m.id).filter((k) => k !== id)
    const next = await page.evaluate(
      ({ photoId, ids, revision }) =>
        window.irodori.mutateMasks(photoId, revision, { operations: [{ kind: 'reorder', ids }] }),
      { photoId: photo.id, ids: [rest[0], id, rest[1], rest[2]], revision: history.revision },
    )
    await navigationReady(page, photo.id, next.revision)
    await navigateInspector(page, 'Masks')
    for (const [role, key] of [
      ['earlier', rest[1]],
      ['later', rest[0]],
    ] as const) {
      await activateButton(page.locator(`[data-mask-id="${key}"] [data-mask-select]`))
      await maskDetailTab(page, 'Adjustments')
      const overlay = page.getByRole('checkbox', { name: 'Show overlay' })
      if (await overlay.isChecked()) await overlay.uncheck()
      const color = page
        .getByTestId('masks-panel')
        .getByRole('button', { name: 'Color', exact: true })
      if ((await color.getAttribute('aria-expanded')) === 'false') await activateButton(color)
      for (const name of ['Exposure', 'Saturation'] as const) {
        const result = await measureLocalControl(irodori, photo.id, key, name, true)
        info.annotations.push({
          type: 'mixed-control',
          description: JSON.stringify({ role, ...result }),
        })
        if (role === 'later' && name === 'Saturation') {
          // This root starts at +5. The reversal passes exactly through
          // that value before the last move. The draft must survive it.
          expect(result.lastInputToPreviewMs).not.toBeNull()
          expect(result.lastInputToPreviewMs!).toBeLessThan(result.lastInputToNormalMs!)
        }
      }
    }
  },
)

test(
  '24 MP raster Fit: one, two and three Texture-only roots',
  foregroundTest('Measure warmed 6000 × 4000 raster Photo feedback under automatic admission.'),
  async ({ irodori }, info) => {
    test.setTimeout(360000)
    const { app, page } = irodori
    const source = info.outputPath('scaled-bird.jpg')
    await sharp(bird).resize(6000, 4000, { fit: 'cover' }).jpeg({ quality: 95 }).toFile(source)
    const windowHandle = await app.browserWindow(page)
    await windowHandle.evaluate((win) => {
      win.unmaximize()
      win.setContentSize(1440, 900)
    })
    const toggle = page.getByTestId('console-toggle')
    if ((await toggle.getAttribute('aria-expanded')) === 'true') await activateButton(toggle)
    await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
    await importPhotos(app, page, [source], false, 'renderer', 60000)
    const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
    const hash = sha(await readFile(source))
    expect(photo.sourceSha256).toBe(hash)
    for (const count of [1, 2, 3]) {
      const id = randomUUID()
      const next = await page.evaluate(
        async ({ photoId, id, count }) => {
          const { revision } = await window.irodori.getEdits(photoId)
          return window.irodori.mutateMasks(photoId, revision, {
            operations: [
              {
                kind: 'create',
                id,
                name: `Texture ${count}`,
                gradient: {
                  kind: 'linear',
                  start: { x: 0.15, y: 0.12 * count },
                  end: { x: 0.8, y: 0.9 },
                },
              },
              { kind: 'update', id, texture: count === 2 ? -25 : 25 },
            ],
          })
        },
        { photoId: photo.id, id, count },
      )
      await navigationReady(page, photo.id, next.revision)
      await navigateInspector(page, 'Masks')
      await activateButton(page.locator(`[data-mask-id="${id}"] [data-mask-select]`))
      await maskDetailTab(page, 'Adjustments')
      const overlay = page.getByRole('checkbox', { name: 'Show overlay' })
      if (await overlay.isChecked()) await overlay.uncheck()
      const result = await measureLocalControl(irodori, photo.id, id, 'Texture', true)
      info.annotations.push({
        type: '24mp',
        description: JSON.stringify({ hash, count, ...result }),
      })
    }
  },
)

for (const configuration of masked) {
  for (const size of [{ width: 1100, height: 700, console: true }, fitSize]) {
    test(
      `${configuration} at ${size.width} by ${size.height} preserves masked native navigation`,
      foregroundTest(
        'Owns native focus, middle-button pointer lock and foreground GPU presentation timing.',
      ),
      async ({ irodori }, info) => {
        test.setTimeout(180000)
        const { app, page } = irodori
        page.on('pageerror', (error) => {
          void writeFile(info.outputPath('renderer-stack.txt'), error.stack ?? error.message)
        })
        const { source, sourceSha256, photo, root, model, revision, history } =
          await prepareFixture(irodori, configuration, size)
        const coverage = await page.evaluate(
          async ({ photoId, revision, maskIds }) => {
            const result = await window.irodori.prepareMaskCoverage({ photoId, revision, maskIds })
            const descriptors = (values: typeof result.coverages) =>
              Object.fromEntries(
                Object.entries(values).map(([id, value]) => [
                  id,
                  { key: value.key, hash: value.hash, width: value.width, height: value.height },
                ]),
              )
            return {
              sourceIdentity: result.sourceIdentity,
              coverages: descriptors(result.coverages),
              ranges: descriptors(result.rangeBases ?? {}),
            }
          },
          {
            photoId: photo.id,
            revision,
            maskIds: history.settings.maskStack.map((mask) => mask.id),
          },
        )
        expect(
          Object.keys(coverage.coverages).length + Object.keys(coverage.ranges).length,
        ).toBeGreaterThan(0)
        const resources = await page.evaluate(async (photoId) => {
          const request = crypto.randomUUID()
          try {
            const frame = (await window.irodori.requestFullPreview(
              photoId,
              request,
            )) as DisplayPreview
            return {
              photoId: frame.photoId,
              revision: frame.settingsRevision,
              sha256: frame.sha256,
              width: frame.width,
              height: frame.height,
              prepared: frame.preparedMaskStack ?? null,
              linear: frame.linear && {
                sha256: frame.linear.sha256,
                prepared: frame.linear.preparedMasks ?? null,
              },
            }
          } finally {
            await window.irodori.releaseFullPreview(request)
          }
        }, photo.id)
        expect(resources.photoId).toBe(photo.id)
        expect(resources.revision).toBe(revision)
        if (configuration === 'bird-texture-25')
          expect(resources.prepared?.key).toMatch(/^[a-f0-9]{64}$/)
        await navigationReady(page, photo.id, revision)
        await focusPreviewWindow(app, page)
        const canvas = page.getByTestId('main-preview'),
          viewport = page.getByTestId('preview-viewport')
        let observer = await navigationObserver(page)
        const coverageWitness = await coverageRequestWitness(app)
        const historyRead = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
        const output: Record<string, unknown> = {
          configuration,
          size,
          source,
          sourceSha256,
          model,
          resources,
          revision,
          coverage,
        }
        const pressZoom = async (key: '0' | '1') => {
          await focusPreviewWindow(app, page)
          await canvas.focus()
          await expect(canvas).toBeFocused()
          const count = await observer.evaluate((control) => control.shortcuts().length)
          await page.keyboard.press(key)
          const delivered = await observer.evaluate(
            (control, from) => control.shortcuts().slice(from),
            count,
          )
          output.lastShortcut = { key, delivered }
          expect(delivered).toEqual([
            { key, trusted: true, target: 'main-preview', focusedCanvas: true },
          ])
          return observer.evaluate(
            (control, shortcut) => control.settle(shortcut === '1' ? '100%' : 'fit'),
            key,
          )
        }
        let dragDiagnostics: Awaited<ReturnType<typeof startSpatialDiagnostics>> | undefined
        const receipt = async () =>
          writeFile(
            info.outputPath('masked-navigation-native.json'),
            JSON.stringify(output, null, 2),
          )
        try {
          const initial = await observer.evaluate((control) => control.settle())
          expect(initial.pose.fit).toBe(true)
          output.initial = initial
          output.device = await app.evaluate(async ({ app, screen }) => ({
            versions: process.versions,
            platform: process.platform,
            arch: process.arch,
            gpu: await app.getGPUInfo('complete'),
            displays: screen.getAllDisplays(),
          }))
          output.geometry = await page.evaluate(() => {
            const c = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!,
              v = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
            const gl = c.dataset.backend === 'webgl2' ? c.getContext('webgl2') : null
            const debug = gl?.getExtension('WEBGL_debug_renderer_info')
            return {
              webglRenderer:
                gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : null,
              dpr: devicePixelRatio,
              screen: [screen.width, screen.height],
              content: [innerWidth, innerHeight],
              backing: [c.width, c.height],
              viewport: { width: v.clientWidth, height: v.clientHeight },
              image: [v.dataset.imageWidth, v.dataset.imageHeight],
              policy: {
                backend: c.dataset.backend,
                precision: c.dataset.interactivePolicy,
                tileBatch: c.dataset.tileBatch,
                cache: c.dataset.presentationCache,
                kernel: c.dataset.tileKernel,
              },
            }
          })
          const oneToOne = await pressZoom('1')
          expect(oneToOne.pose.scale).toBe(1)
          output.oneToOne = oneToOne
          // Five round trips for both routes, including all intended warmed poses.
          await observer.evaluate((control) => control.warm())
          const profiler =
            process.env.IRODORI_MASK_NAVIGATION_PROFILE === '1'
              ? await page.context().newCDPSession(page)
              : null
          if (profiler) {
            await profiler.send('Profiler.enable')
            await profiler.send('Profiler.start')
          }
          const before = await observer.evaluate((control) => control.start())
          const preparationBefore = await coverageWitness.evaluate((control) => control.read())
          const batches = []
          for (let batch = 0; batch < 3; batch++) {
            batches.push({
              pan: await observer.evaluate((control) => control.batch('pan', 16)),
              zoom: await observer.evaluate((control) => control.batch('zoom', 16)),
            })
          }
          const warm = await observer.evaluate((control) => control.stop())
          if (profiler) {
            const profile = await profiler.send('Profiler.stop')
            await writeFile(
              info.outputPath('navigation.cpuprofile'),
              JSON.stringify(profile.profile),
            )
            await profiler.detach()
          }
          output.warm = { before, batches, ...warm }
          const samples = batches.flatMap((batch) => [...batch.pan, ...batch.zoom])
          output.timings = {
            observation: distribution(samples.map((s) => s.observedMs)),
            gpu: distribution(samples.map((s) => s.gpuMs)),
            completion: distribution(samples.map((s) => s.completionMs)),
            pan: distribution(batches.flatMap((b) => b.pan.map((s) => s.observedMs))),
            zoom: distribution(batches.flatMap((b) => b.zoom.map((s) => s.observedMs))),
          }
          await receipt()
          expect(warm.probe).toEqual({
            serializations: 0,
            bytes: 0,
            clones: 0,
            glUploads: 0,
            histogramReads: 0,
          })
          expect(warm.payloads).toBe(0)
          expect(await coverageWitness.evaluate((control) => control.read())).toBe(
            preparationBefore,
          )
          expect(warm.final.pose.scale).toBeCloseTo(before.pose.scale, 10)
          expect(warm.final.pose.x).toBeCloseTo(before.pose.x, 8)
          expect(warm.final.pose.y).toBeCloseTo(before.pose.y, 8)
          expect({
            ...warm.final,
            pose: before.pose,
            presented: before.presented,
            requestedSerial: before.requestedSerial,
            completedSerial: before.completedSerial,
            presentationSerial: before.presentationSerial,
          }).toEqual(before)
          for (const sample of samples) {
            expect(sample.after.pose).not.toEqual(sample.before.pose)
            expect(sample.after.quality).toBe('normal')
            expect(sample.after.policy).toBe('reference')
          }
          for (const batch of batches)
            for (const sample of batch.zoom) {
              const point = sample.point
              for (const axis of ['x', 'y'] as const)
                expect(
                  (point[axis] - sample.after.pose[axis]) / sample.after.pose.scale,
                ).toBeCloseTo(
                  (point[axis] - sample.before.pose[axis]) / sample.before.pose.scale,
                  4,
                )
            }
          // New tiles and burst coalescing are deliberately outside warmed distributions.
          await observer.evaluate((control) => control.start())
          const reversal = await observer.evaluate((control) => control.reversal())
          const burst = await observer.evaluate((control) => control.stop())
          output.reversal = {
            sample: reversal,
            ...burst,
            coalescedInputs:
              burst.inputs.length -
              (reversal.after.presentationSerial - reversal.before.presentationSerial),
            requestSerialGap: reversal.after.requestedSerial - reversal.before.requestedSerial,
          }
          expect(burst.probe.serializations + burst.probe.clones + burst.payloads).toBe(0)
          await pressZoom('1')
          await observer.evaluate((control) => control.start())
          const large = await observer.evaluate((control) => control.batch('large', 4))
          output.newTiles = {
            samples: large,
            ...(await observer.evaluate((control) => control.stop())),
          }
          expect(
            large.every(
              (s) => s.after.uploads === before.uploads && s.after.analysis === before.analysis,
            ),
          ).toBe(true)
          if (configuration === 'raw-range')
            expect(large.some((s) => s.after.tiles > s.before.tiles)).toBe(true)
          else expect(large.every((s) => s.after.prepared === before.prepared)).toBe(true)
          dragDiagnostics = await startSpatialDiagnostics(app, page)
          await focusPreviewWindow(app, page)
          await canvas.focus()
          await observer.evaluate((control) => control.settle('100%'))
          await canvas.hover()
          const target = await canvas.evaluate((element) => {
            const box = element.getBoundingClientRect()
            const center = {
              x: Math.floor(box.x + box.width / 2),
              y: Math.floor(box.y + box.height / 2),
            }
            return {
              center,
              focused: document.hasFocus() && document.activeElement === element,
              hit: document.elementFromPoint(center.x, center.y) === element,
              hovered: element.matches(':hover'),
            }
          })
          output.dragTarget = target
          expect(target).toMatchObject({ focused: true, hit: true, hovered: true })
          const { center } = target
          const nativeBefore = await observer.evaluate((control) => control.start())
          await page.mouse.down({ button: 'middle' })
          await expect
            .poll(() => viewport.evaluate((el) => document.pointerLockElement === el))
            .toBe(true)
          await page.mouse.move(center.x - 20, center.y - 10)
          const nativeFrame = await observer.evaluate(
            (control, before) => control.nativeFinish(before, 'mousemove'),
            nativeBefore,
          )
          expect(nativeFrame.after.pose.x).not.toBe(nativeBefore.pose.x)
          expect(nativeFrame.after.pose.y).not.toBe(nativeBefore.pose.y)
          await page.mouse.up({ button: 'middle' })
          await expect
            .poll(() => viewport.evaluate((el) => document.pointerLockElement === el))
            .toBe(false)
          await expect(viewport).toHaveAttribute('data-dragging', 'false')
          await expect(viewport).toHaveAttribute('data-gliding', 'false', { timeout: 5000 })
          const released = await observer.evaluate((control) => control.settle())
          await page.mouse.move(center.x + 20, center.y + 10)
          expect((await observer.evaluate((control) => control.snapshot())).pose).toEqual(
            released.pose,
          )
          expect(await viewport.evaluate((el) => el.hasPointerCapture(1))).toBe(false)
          output.native = {
            frame: nativeFrame,
            ...(await observer.evaluate((control) => control.stop())),
          }
          output.dragDiagnostics = await dragDiagnostics.finish()
          dragDiagnostics = undefined
          // Real Chromium wheel delivery also reaches the same production handler.
          const wheelBefore = await observer.evaluate((control) => control.start())
          await page.mouse.wheel(6, 0)
          output.nativeWheel = await observer.evaluate(
            (control, before) => control.nativeFinish(before, 'wheel'),
            wheelBefore,
          )
          await observer.evaluate((control) => control.stop())
          const restored = await pressZoom('0')
          expect(restored.pose).toEqual(initial.pose)
          output.restored = restored
          expect(await historyRead()).toEqual(history)
          await navigationReady(page, photo.id, revision)
          await canvas.screenshot({ path: info.outputPath('restored-fit.png') })
          const beforeEditPixels = await displayedPixels(canvas)
          await observer.evaluate((control) => control.close())
          await observer.dispose()
          await page.evaluate(
            ({ photoId, revision, root }) =>
              window.irodori.mutateMasks(photoId, revision, {
                operations: [{ kind: 'update', id: root, light: { exposureEv: 0.65 } }],
              }),
            { photoId: photo.id, revision, root },
          )
          await navigationReady(page, photo.id, revision + 1)
          observer = await navigationObserver(page)
          const edited = await historyRead()
          expect(edited.snapshots).toHaveLength(history.snapshots.length + 1)
          expect(edited.settings.maskStack.find((mask) => mask.id === root)?.light.exposureEv).toBe(
            0.65,
          )
          output.edited = await observer.evaluate((control) => control.settle())
          const editedFrame = await observer.evaluate((control) => control.snapshot())
          expect(editedFrame.revision).toBe(String(revision + 1))
          expect(await displayedPixels(canvas)).not.toBe(beforeEditPixels)
          if (configuration === 'raw-range') expect(editedFrame.analysis).not.toBe(initial.analysis)
          if (configuration === 'bird-texture-25')
            expect(editedFrame.prepared).not.toBe(initial.prepared)
          await pressZoom('1')
          await observer.evaluate((control) => control.warm())
          await observer.evaluate((control) => control.start())
          const editedSamples = await observer.evaluate((control) => control.batch('pan', 16))
          const editedNavigation = await observer.evaluate((control) => control.stop())
          output.afterEdit = { samples: editedSamples, ...editedNavigation }
          expect(editedNavigation.probe).toEqual({
            serializations: 0,
            bytes: 0,
            clones: 0,
            glUploads: 0,
            histogramReads: 0,
          })
          expect(editedNavigation.payloads).toBe(0)
          expect(
            editedSamples.every(
              (s) =>
                s.after.prepared === editedFrame.prepared &&
                s.after.uploads === editedFrame.uploads &&
                s.after.analysis === editedFrame.analysis,
            ),
          ).toBe(true)
          await pressZoom('0')
          expect(await historyRead()).toEqual(edited)
          expect(sha(await readFile(source))).toBe(sourceSha256)
          const original = registeredFixtureSource(
            join(irodori.userDataDir, 'folder-library-v1'),
            photo.id,
          )
          expect(sha(await readFile(original))).toBe(sourceSha256)
          output.modelManifestSha256 = sha(
            await readFile('assets/app/object-selection/manifest.json'),
          )
          output.historyPreserved = true
          output.originalsPreserved = true
          await receipt()
          const timing = distribution(samples.map((s) => s.observedMs))
          expect
            .soft(timing.p95, 'Warmed input → presentation observation p95')
            .toBeLessThanOrEqual(33)
          expect
            .soft(timing.p99, 'Warmed input → presentation observation p99')
            .toBeLessThanOrEqual(50)
          expect.soft(timing.max, 'No warmed stall over 100 ms').toBeLessThanOrEqual(100)
          expect
            .soft(
              distribution(samples.map((s) => s.gpuMs)).p95,
              'Final full-quality completion p95',
            )
            .toBeLessThanOrEqual(200)
        } finally {
          if (dragDiagnostics) {
            output.dragDiagnostics = await dragDiagnostics.finish()
            output.nativeAttempt = await observer.evaluate((control) => control.stop())
          }
          await receipt()
          await page.mouse.up({ button: 'middle' })
          await observer.evaluate((control) => control.close())
          await observer.dispose()
          await coverageWitness.evaluate((control) => control.close())
          await coverageWitness.dispose()
        }
      },
    )
  }
}

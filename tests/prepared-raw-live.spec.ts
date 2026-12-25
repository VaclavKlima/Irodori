import { setTimeout as wait } from 'node:timers/promises'
import { expect, test, type DesktopSession } from './electron.fixture'
import { activateButton } from './button.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { observeFitDraftPixels } from './fit-draft-pixels.helpers'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { openInspectorTool } from './inspector.helpers'
import { navigationReady } from './masked-navigation-native.helpers'
import { fitPaint } from './fit-paint.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { rawTimeline } from './raw-timeline.helpers'
import { directionalResponses, preparedFeedback } from './prepared-feedback.helpers'
import type { InteractiveFit } from '../src/shared/edited-view'

async function prepare(
  { app, page }: DesktopSession,
  count = 4,
  large = false,
  switchable = false,
) {
  await setEditorContentSize(app, page, 1440, 900)
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  if (large)
    await page.evaluate(() =>
      window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 }),
    )
  await importPhotos(
    app,
    page,
    [
      large ? 'assets/tests/images/raw/sony-dslr-a900/_DSC7969.ARW' : 'tests/fixtures/sony-zv1.ARW',
      ...(switchable ? ['tests/fixtures/photos/alpine-lake.jpg'] : []),
    ],
    false,
    'renderer',
  )
  if (switchable)
    await activateButton(
      page.getByRole('button', { name: 'Select sony-zv1.ARW', exact: true }),
      'renderer',
    )
  const photo = await page.evaluate(async () =>
    (await window.irodori.listPhotos()).photos.find((p) => p.filename.endsWith('.ARW'))!,
  )
  await page.evaluate(
    ({ photo, count }) =>
      window.irodori.mutateMasks(photo.id, 0, {
        operations: Array.from({ length: count }, (_, i) => {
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
              texture: i === Math.min(count - 1, 1) ? 12 : 0,
              light: { exposureEv: i % 2 ? 0.3 : -0.15 },
              color: { temperature: 8, saturation: 5 },
            },
          ]
        }).flat(),
      }),
    { photo, count },
  )
  await navigationReady(page, photo.id, 1)
  return photo.id
}

for (const name of ['Exposure', 'Temperature'] as const) {
  test(`native prepared ${name}: fenced pixels, graph, reversal and Undo`, async ({
    irodori,
  }, info) => {
    test.skip(process.platform !== 'darwin', 'Mac editable Fit')
    test.setTimeout(120000)
    const { app, page } = irodori
    const large = process.env.IRODORI_LIVE_A900 === '1'
    const id = await prepare(irodori, 4, large)
    await openInspectorTool(page, name === 'Exposure' ? 'Light' : 'Color')
    const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
    const original = await history()
    const range = page.getByRole('slider', { name, exact: true })
    const main = page.getByTestId('main-preview')
    const token = await main.getAttribute('data-preview-request-id')
    const generation = await main.getAttribute('data-target-generation')
    const inventory = await main.evaluate((c) =>
      Object.fromEntries(
        Object.entries(c.dataset).filter(([k]) =>
          /Bytes|cacheSlots|targetGeneration|tileBatch/.test(k),
        ),
      ),
    )
    const draft = page.locator('[data-fit-edit]')
    const graph = page.locator('[data-preview-samples] svg[data-animating="false"] path[d]')
    const pixels = await page.evaluateHandle(observeFitDraftPixels)
    const jobs = await rawTimeline(app, id, true)
    const replies = await app.evaluateHandle(({ ipcMain }) => {
      type Handler = (...args: unknown[]) => Promise<InteractiveFit | null>
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const original = handlers.get('preview:edit-fit')!
      const bins = new Map<number, number[][]>()
      handlers.set('preview:edit-fit', async (...args) => {
        const reply = await original(...args)
        if (reply?.histogram && reply.edit) bins.set(reply.edit.serial, reply.histogram.rgb)
        return reply
      })
      return {
        get: (n: number) => bins.get(n),
        close: () => handlers.set('preview:edit-fit', original),
      }
    })
    const hashes: string[] = []
    const paths: string[] = []
    try {
      await range.focus()
      const inputs = name === 'Exposure' ? ['1', '0', '-0.5', '1'] : ['6300', '4400', '6300']
      for (const [i, value] of inputs.entries()) {
        // A controlled input, not a foreground pointer measurement.
        await range.evaluate((e, value) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, value)
          e.dispatchEvent(new Event('input', { bubbles: true }))
        }, value)
        await expect(draft).toHaveAttribute(
          'data-fit-edit',
          new RegExp(`"serial":${i + 1}([,}])`),
          { timeout: 5000 },
        )
        await expect(draft).toBeVisible()
        await expect(main).not.toBeVisible()
        await expect(draft).toHaveAttribute('data-target-generation', generation!)
        const edit = JSON.parse((await draft.getAttribute('data-fit-edit'))!)
        expect(edit).toMatchObject({ photoId: id, requestId: token, revision: 1, serial: i + 1 })
        expect(name === 'Exposure' ? edit.exposureEv : edit.whiteBalance.kelvin).toBe(Number(value))
        const receipt = await jobs.evaluate(
          (read, n) => read(false).conversions.find((c) => c.serial === n),
          i + 1,
        )
        const drawn = await pixels.evaluate((o) => o.read())
        expect(drawn.errors).toEqual([])
        expect(drawn.hash).toMatch(/^[a-f0-9]{64}$/)
        expect(drawn.hash).toBe(receipt?.hash)
        hashes.push(drawn.hash!)
        const bins = (await replies.evaluate((o, n) => o.get(n), i + 1))!
        const max = Math.max(1, ...bins.flat())
        const expected = bins.map(
          (channel) =>
            `M0,96 ${channel.map((n, j) => `L${(j * 256) / channel.length},${96 - (n / max) * 94}`).join(' ')} L255,96Z`,
        )
        await expect
          .poll(() => graph.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d'))))
          .toEqual(expected)
        paths.push(expected.join(';'))
        expect((await history()).revision).toBe(1)
      }
      expect(hashes[0]).not.toBe(hashes[1])
      expect(hashes[0]).toBe(hashes.at(-1))
      expect(paths[0]).not.toBe(paths[1])
      expect(paths[0]).toBe(paths.at(-1))
      await range.evaluate((e) => (e as HTMLInputElement).blur())
      await navigationReady(page, id, 2)
      expect((await history()).cursor).toBe(original.cursor + 1)
      await expect(draft).toHaveCount(0)
      await activateButton(page.getByRole('button', { name: 'Undo', exact: true }), 'renderer')
      await navigationReady(page, id, 3)
      expect((await history()).settings).toEqual(original.settings)
    } finally {
      await replies.evaluate((o) => {
        o.close()
      })
      await pixels.evaluate((o) => o.close())
      const { conversions, timeline, reopen } = await jobs.evaluate((read) => read())
      info.annotations.push({
        type: 'prepared-correctness',
        description: JSON.stringify({
          name,
          large,
          hashes,
          conversions,
          timeline,
          reopen,
          inventory,
        }),
      })
    }
  })
}

// A hidden-window regression, not a substitute for trusted pointer timing.
// Includes a second gesture on the restored native owner after Undo.
test('prepared RAW sustains both control reversals through a cached Undo', async ({
  irodori,
}, info) => {
  test.skip(process.platform !== 'darwin', 'Mac editable Fit')
  test.setTimeout(120000)
  const { app, page } = irodori
  const count = Number(process.env.IRODORI_LIVE_ROOTS ?? 4)
  expect([1, 4, 6, 12]).toContain(count)
  const large = process.env.IRODORI_LIVE_A900 === '1'
  const id = await prepare(irodori, count, large)
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
  const original = await history()
  const jobs = await rawTimeline(app, id, true)
  try {
    for (const [i, name] of (['Exposure', 'Temperature'] as const).entries()) {
      await openInspectorTool(page, name === 'Exposure' ? 'Light' : 'Color')
      const range = page.getByRole('slider', { name, exact: true })
      await range.focus()
      const feedback = await page.evaluateHandle(preparedFeedback)
      const revision = 1 + i * 2
      const result = await range.evaluate(
        async (element, { name, id, revision, feedback }) => {
          const range = element as HTMLInputElement
          const inputs: { ev: number; at: number; observed?: number }[] = []
          const main = document.querySelector<HTMLElement>('[data-testid="main-preview"]')!
          const token = main.dataset.previewRequestId,
            generation = main.dataset.targetGeneration
          let frame: number
          let up = 0
          let blank = 0
          const sample = () => {
            const draft = document.querySelector<HTMLCanvasElement>('[data-fit-edit]')
            const graph = document.querySelector<SVGSVGElement>(
              '[data-preview-samples] svg[data-animating="false"]',
            )
            const paths = graph?.querySelectorAll('path[d]')
            const visible = (c: Element) =>
              c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
            if (draft && visible(draft)) {
              const edit = JSON.parse(draft.dataset.fitEdit!)
              feedback.sample(inputs, performance.now(), !!up, {
                serial: edit.serial,
                value: name === 'Temperature' ? edit.whiteBalance.kelvin : edit.exposureEv,
                authorized:
                  edit.photoId === id &&
                  edit.requestId === token &&
                  edit.revision === revision &&
                  draft.dataset.targetGeneration === generation,
                image: edit.sha256,
                graphSerial: Number(graph?.dataset.fitEditSerial),
                graph:
                  paths?.length === 3
                    ? Array.from(paths, (p) => p.getAttribute('d')).join(';')
                    : '',
              })
            } else if (
              !Array.from(
                document.querySelectorAll(
                  '[data-testid="main-preview"],[data-testid="edited-view"],[data-testid="retained-preview"]',
                ),
              ).some(visible)
            )
              blank++
            frame = requestAnimationFrame(sample)
          }
          frame = requestAnimationFrame(sample)
          for (const sign of [1, -1, 1]) {
            for (let step = 0; step < 24; step++) {
              const offset = sign === 1 ? step : 23 - step
              const ev = name === 'Exposure' ? (offset - 11) / 10 : 4000 + offset * 100
              if (inputs.at(-1)?.ev === ev) continue
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
                range,
                String(ev),
              )
              inputs.push({ at: performance.now(), ev: range.valueAsNumber })
              range.dispatchEvent(new Event('input', { bubbles: true }))
              await new Promise((resolve) => setTimeout(resolve, 25))
            }
          }
          up = performance.now()
          range.blur()
          await new Promise((resolve) => setTimeout(resolve, 650))
          cancelAnimationFrame(frame)
          return { inputs, up, blank, ...feedback.read() }
        },
        { name, id, revision, feedback },
      )
      const segments = directionalResponses(result.inputs, result.up)
      info.annotations.push({
        type: 'controlled-reversals',
        description: JSON.stringify({ name, count, large, ...result, segments }),
      })
      expect.soft(segments).toHaveLength(3)
      expect
        .soft(
          segments.every((s) => s.count > 0),
          JSON.stringify(segments),
        )
        .toBe(true)
      expect.soft(result.stale).toBe(0)
      expect.soft(result.blank).toBe(0)
      await navigationReady(page, id, revision + 1)
      expect((await history()).cursor).toBe(original.cursor + 1)
      await activateButton(page.getByRole('button', { name: 'Undo', exact: true }), 'renderer')
      await navigationReady(page, id, revision + 2)
      expect((await history()).settings).toEqual(original.settings)
    }
  } finally {
    const { reopen, conversions, timeline } = await jobs.evaluate((read) => read())
    info.annotations.push({
      type: 'controlled-worker',
      description: JSON.stringify({ reopen, conversions, timeline }),
    })
  }
})

test('prepared RAW pauses across real idle expiry, resumes, cancels and preserves native 100%', async ({
  irodori,
}, info) => {
  test.skip(process.platform !== 'darwin', 'Mac editable Fit')
  test.setTimeout(100000)
  const { app, page } = irodori
  const id = await prepare(irodori)
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
  const original = await history()
  await openInspectorTool(page, 'Light')
  const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
  const draft = page.locator('[data-fit-edit]')
  const input = (value: string) =>
    slider.evaluate((range, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range, value)
      range.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  const jobs = await rawTimeline(app, id, true)
  try {
    await slider.focus()
    await input('0.5')
    await expect(draft).toBeVisible()
    await wait(25000)
    await input('-0.5')
    await expect(draft).toHaveAttribute('data-fit-edit', /"exposureEv":-0\.5/)
    expect(await history()).toEqual(original)
    await slider.press('Escape')
    await expect(draft).toHaveCount(0)
    await expect
      .poll(() =>
        jobs.evaluate((read) => read(false).timeline.some((t) => t.kind === 'released-fit')),
      )
      .toBe(true)
    expect(await history()).toEqual(original)
    const zoom = page.getByRole('combobox', { name: 'Preview zoom' })
    await zoom.selectOption('1')
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-scale', '1')
    await slider.focus()
    await input('0.75')
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await expect(draft).toHaveCount(0)
    await slider.press('Escape')
    await zoom.selectOption('fit')
    await navigationReady(page, id, 1)
    expect(await history()).toEqual(original)
  } finally {
    const { conversions, timeline } = await jobs.evaluate((read) => read())
    info.annotations.push({
      type: 'paused-control',
      description: JSON.stringify({ conversions, timeline }),
    })
  }
})

test('a late prepared conversion cannot cover a settled switch destination', async ({
  irodori,
}) => {
  test.skip(process.platform !== 'darwin', 'Mac editable Fit')
  test.setTimeout(80000)
  const { app, page } = irodori
  await prepare(irodori, 4, false, true)
  await openInspectorTool(page, 'Light')
  const other = await page.evaluate(
    async () =>
      (await window.irodori.listPhotos()).photos.find((p) => p.filename === 'alpine-lake.jpg')!.id,
  )
  const gate = await app.evaluateHandle(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => Promise<InteractiveFit | null>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const original = handlers.get('preview:edit-fit')!
    let release!: () => void
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    let held = false
    handlers.set('preview:edit-fit', async (...args) => {
      const reply = await original(...args)
      held = !!reply?.pixels.byteLength
      await waiting
      return reply
    })
    return {
      held: () => held,
      close: () => {
        handlers.set('preview:edit-fit', original)
        release()
      },
    }
  })
  try {
    const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
    await slider.focus()
    await slider.evaluate((range) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range, '0.5')
      range.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await expect.poll(() => gate.evaluate((g) => g.held())).toBe(true)
    await activateButton(
      page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }),
      'renderer',
    )
    await navigationReady(page, other, 0)
    const witness = await page.evaluateHandle(fitPaint)
    const held = await page.evaluateHandle(
      ({ witness, other }) => {
        const main = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
        const geometry = [
          main.clientWidth,
          main.clientHeight,
          main.width,
          main.height,
          devicePixelRatio,
        ].join(':')
        let stale = 0,
          blank = 0,
          frame: number
        const tick = () => {
          const layers = witness.surfaces()
          if (!layers.length) blank++
          if (
            layers.some(
              (f) => f.source !== other || f.revision !== '0' || f.geometry !== geometry,
            ) ||
            document.querySelector('[data-fit-edit]')
          )
            stale++
          frame = requestAnimationFrame(tick)
        }
        tick()
        return () => {
          cancelAnimationFrame(frame)
          return { stale, blank }
        }
      },
      { witness, other },
    )
    await gate.evaluate((g) => g.close())
    await page.evaluate(async () => {
      for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame)
    })
    expect(await held.evaluate((read) => read())).toEqual({ stale: 0, blank: 0 })
    await navigationReady(page, other, 0)
  } finally {
    await gate.evaluate((g) => g.close())
  }
})

for (const mode of ['active', 'paused', 'escape'] as const) {
  test(
    `prepared lease over 25 seconds: ${mode}`,
    foregroundTest('Real pointer capture over the idle deadline.'),
    async ({ irodori }) => {
      test.setTimeout(120000)
      const { page, app } = irodori
      const id = await prepare(irodori)
      const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
      const original = await history()
      await openInspectorTool(page, 'Light')
      await focusPreviewWindow(app, page)
      const range = page.getByRole('slider', { name: 'Exposure', exact: true })
      await range.scrollIntoViewIfNeeded()
      const box = (await range.boundingBox())!
      const move = (ratio: number) =>
        page.mouse.move(box.x + box.width * ratio, box.y + box.height / 2)
      const jobs = await rawTimeline(app, id, true)
      const observed = await page.evaluateHandle(async () => {
        const start = performance.now()
        const events: { at: number; event: string; value?: number }[] = []
        const mark = (event: string, value?: number) =>
          events.push({ event, at: performance.now() - start, value })
        mark('display', (await window.irodori.getDisplayState()).generation)
        const off = window.irodori.onDisplayState((target) => mark('display', target.generation))
        const unlisten = window.irodori.onLibraryEvent((e) => {
          if (e.editsChanged) mark('revision', e.editsChanged.revision)
        })
        const input = (e: Event) => {
          if (e.isTrusted) mark(e.type, (e.target as HTMLInputElement)?.valueAsNumber)
        }
        const kinds = [
          'input',
          'pointerup',
          'pointercancel',
          'lostpointercapture',
          'blur',
          'keydown',
        ]
        for (const k of kinds) window.addEventListener(k, input, true)
        return () => {
          off()
          unlisten()
          for (const k of kinds) window.removeEventListener(k, input, true)
          return events
        }
      })
      try {
        await move(0.61)
        await page.mouse.down()
        try {
          const draft = page.locator('[data-fit-edit]')
          await expect(draft).toBeVisible()
          const first = await draft.getAttribute('data-fit-edit')
          const start = performance.now()
          if (mode === 'active')
            for (let i = 0; i < 50; i++) {
              await wait(Math.max(0, start + 500 * (i + 1) - performance.now()))
              await move(0.6 + (i % 10) * 0.02)
            }
          else await wait(25000)
          await move(0.38)
          await expect(draft).not.toHaveAttribute('data-fit-edit', first!)
          await expect(draft).toBeVisible()
          await expect
            .poll(async () => JSON.parse((await draft.getAttribute('data-fit-edit'))!).exposureEv)
            .toBe(Number(await range.inputValue()))
          expect((await history()).revision).toBe(1)
          if (mode === 'escape') await page.keyboard.press('Escape')
        } finally {
          await page.mouse.up()
        }
        await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
        if (mode !== 'escape') {
          await navigationReady(page, id, 2)
          expect((await history()).cursor).toBe(original.cursor + 1)
          await page.getByRole('button', { name: 'Undo', exact: true }).click()
          await navigationReady(page, id, 3)
        } else expect((await history()).revision).toBe(1)
        expect((await history()).settings).toEqual(original.settings)
        await expect
          .poll(() =>
            jobs.evaluate((read) => read(false).timeline.some((t) => t.kind === 'released-fit')),
          )
          .toBe(true)
      } finally {
        const { timeline, conversions, reopen } = await jobs.evaluate((read) => read())
        const events = await observed.evaluate((read) => read())
        test.info().annotations.push({
          type: 'fit-lifetime',
          description: JSON.stringify({ mode, timeline, conversions, reopen, events }),
        })
      }
    },
  )
}

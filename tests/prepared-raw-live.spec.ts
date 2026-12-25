import { setTimeout as wait } from 'node:timers/promises'
import { expect, test, type DesktopSession } from './electron.fixture'
import { activateButton } from './button.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { observeFitDraftPixels } from './fit-draft-pixels.helpers'
import { nativePair, visiblePhoto, watchFitHandoff } from './fit-handoff.helpers'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { openInspectorTool } from './inspector.helpers'
import { navigationReady } from './masked-navigation-native.helpers'
import { fitPaint } from './fit-paint.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { rawTimeline } from './raw-timeline.helpers'
import { directionalResponses, preparedFeedback } from './prepared-feedback.helpers'
import type { InteractiveFit } from '../src/shared/edited-view'
import { a900Frame, a900Policy, orderedRawMasks } from './sony-a900.helpers'
import fixture from '../assets/tests/images/raw/sony-dslr-a900/manifest.json' with { type: 'json' }

async function prepare(
  { app, page }: DesktopSession,
  count = 4,
  large = false,
  switchable = false,
) {
  test.skip(
    large && (process.platform !== 'darwin' || process.arch !== 'arm64'),
    'Apple Silicon camera qualification',
  )
  await setEditorContentSize(app, page, 1440, 900)
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  if (large) await a900Policy(page)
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
  if (large) expect(photo.sourceSha256).toBe(fixture.sha256)
  const jobs = large ? await rawTimeline(app, photo.id, true) : undefined
  try {
    await orderedRawMasks(page, photo.id, count)
    await navigationReady(page, photo.id, 1)
  } finally {
    if (jobs) {
      const { stacks } = await jobs.evaluate((read) => read())
      test.info().annotations.push({ type: 'a900-stack', description: JSON.stringify(stacks) })
    }
  }
  if (large) expect((await a900Frame(page)).image).toEqual([6080, 4048])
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

test(
  'prepared Fit keeps the last image and histogram through a superseded fence',
  foregroundTest(
    'Observe the actual window and submitted draft planes with a held GPU completion.',
  ),
  async ({ irodori }, info) => {
    test.setTimeout(120000)
    const { app, page } = irodori
    const id = await prepare(irodori, 4, true)
    await openInspectorTool(page, 'Light')
    const original = await nativePair(irodori, id, 1)
    const range = page.getByRole('slider', { name: 'Exposure', exact: true })
    const draft = page.locator('[data-fit-edit]')
    const input = (value: string) =>
      range.evaluate((el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)
    const ipc = await watchFitHandoff(app, true)
    const pixels = await page.evaluateHandle(observeFitDraftPixels)
    const pair = async (serial: number) => {
      await expect(draft).toHaveAttribute('data-fit-edit', new RegExp(`"serial":${serial}([,}])`))
      await expect(draft).toBeVisible()
      const graph = page.locator(
        `[data-preview-samples] svg[data-fit-edit-serial="${serial}"][data-animating="false"] path[d]`,
      )
      const bins = (await ipc.evaluate((o, n) => o.bins(n), serial))!
      const max = Math.max(1, ...bins.flat())
      const expected = bins.map(
        (channel) =>
          `M0,96 ${channel.map((v, i) => `L${(i * 256) / channel.length},${96 - (v / max) * 94}`).join(' ')} L255,96Z`,
      )
      await expect
        .poll(() => graph.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d'))))
        .toEqual(expected)
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      return { ...(await pixels.evaluate((o) => o.visible())), window: await visiblePhoto(irodori) }
    }
    try {
      await range.focus()
      await input('0.5')
      const first = await pair(1)
      expect(first.hash).toMatch(/^[a-f0-9]{64}$/)
      await pixels.evaluate((o) => o.holdNext())
      await input('-1')
      await expect.poll(() => pixels.evaluate((o) => o.held())).toBe(true)
      const second = await pixels.evaluate((o) => o.read())
      expect(second.hash).not.toBe(first.hash)
      await input('1.5')
      await range.evaluate((el) => (el as HTMLInputElement).blur())
      await expect.poll(() => ipc.evaluate((o) => o.read().saved)).toEqual([3])
      await pixels.evaluate((o) => o.resume())
      await expect.poll(() => ipc.evaluate((o) => o.read().converted)).toEqual([1, 2, 3])
      const waiting = await pair(1)
      expect.soft(waiting).toEqual(first)
      await ipc.evaluate((o) => o.deliver())
      const last = await pair(3)
      const displayed = await pixels.evaluate((o) => o.pairs())
      expect(displayed).toEqual({
        mismatches: 0,
        samples: [
          { serial: 1, hash: first.hash },
          { serial: 3, hash: last.hash },
        ],
      })
      expect(last.hash).toBe((await pixels.evaluate((o) => o.read())).hash)
      expect(last.hash).not.toBe(first.hash)
      expect(last.window).not.toBe(first.window)
      expect((await pixels.evaluate((o) => o.read())).errors).toEqual([])
      const trace = await ipc.evaluate((o) => o.read())
      info.annotations.push({
        type: 'fit-race',
        description: JSON.stringify({ first, second: second.hash, waiting, last, trace }),
      })
      expect(trace.saved).toEqual([3])
      expect(trace.expired).toBe(0)
    } finally {
      await pixels.evaluate((o) => o.close())
      await ipc.evaluate((o) => o.close())
    }
    const settled = await nativePair(irodori, id, 2)
    const saved = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
    expect(saved.settings.exposureEv).toBe(1.5)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    expect(await nativePair(irodori, id, 3)).toEqual(original)
    await page.evaluate((id) => window.irodori.updateEdits(id, { exposureEv: 1.5 }, 3), id)
    expect(await nativePair(irodori, id, 4)).toEqual(settled)
  },
)

test(
  'prepared Exposure repeats a saved endpoint then changes it after Undo',
  foregroundTest('Use trusted pointer reversals and observe the final draft or native handoff.'),
  async ({ irodori }, info) => {
    test.setTimeout(180000)
    const { app, page } = irodori
    const id = await prepare(irodori, 4, true)
    await openInspectorTool(page, 'Light')
    const original = await nativePair(irodori, id, 1)
    const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
    const initial = await history()
    const range = page.getByRole('slider', { name: 'Exposure', exact: true })
    let first: typeof original | undefined
    let firstValue: number | undefined
    for (const [index, end] of [18, 18, 30].entries()) {
      const revision = 2 + 2 * index
      await focusPreviewWindow(app, page)
      await range.scrollIntoViewIfNeeded()
      const box = (await range.boundingBox())!
      const move = (dx: number) =>
        page.mouse.move(Math.round(box.x + box.width / 2) + dx, Math.round(box.y + box.height / 2))
      await move(0)
      const jobs = await rawTimeline(app, id, true)
      const ipc = await watchFitHandoff(app)
      const trace = await range.evaluateHandle((el, revision) => {
        const range = el as HTMLInputElement
        let inputs = 0,
          up = 0,
          frame = 0,
          last = 0,
          blank = 0,
          stale = 0
        let final: number | undefined, normal: number | undefined
        const main = document.querySelector<HTMLElement>('[data-testid="main-preview"]')!
        const token = main.dataset.previewRequestId
        const input = (e: Event) => {
          if (e.isTrusted) inputs++
        }
        const release = () => {
          up = performance.now()
        }
        range.addEventListener('input', input)
        range.addEventListener('pointerup', release)
        const visible = (c: Element) =>
          c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        const tick = () => {
          const now = performance.now()
          const draft = document.querySelector<HTMLElement>('[data-fit-edit]')
          if (draft && visible(draft)) {
            const edit = JSON.parse(draft.dataset.fitEdit!)
            if (edit.requestId !== token || edit.revision !== revision - 1 || edit.serial < last)
              stale++
            last = edit.serial
            if (
              up &&
              last === inputs &&
              edit.exposureEv === range.valueAsNumber &&
              document.querySelectorAll(
                `svg[data-fit-edit-serial="${last}"][data-animating="false"] path[d]`,
              ).length === 3
            )
              final ??= now - up
          } else if (up) {
            const current = document.querySelector<HTMLElement>('[data-testid="main-preview"]')!
            if (
              current &&
              visible(current) &&
              current.dataset.quality === 'normal' &&
              current.dataset.presentedSettingsRevision === String(revision)
            )
              normal ??= now - up
            if (
              !Array.from(
                document.querySelectorAll(
                  '[data-testid="main-preview"],[data-testid="edited-view"],[data-testid="retained-preview"]',
                ),
              ).some(visible)
            )
              blank++
          }
          frame = requestAnimationFrame(tick)
        }
        tick()
        return () => {
          cancelAnimationFrame(frame)
          range.removeEventListener('input', input)
          range.removeEventListener('pointerup', release)
          return { inputs, up, last, final, normal, blank, stale }
        }
      }, revision)
      try {
        await page.mouse.down()
        try {
          // Two sustained reversals, no delay after the final movement.
          for (const [from, to] of [
            [0, 36],
            [36, -36],
            [-36, end],
          ])
            for (let x = from; x !== to;) {
              await wait(1000 / 60)
              x += Math.sign(to - x) * 2
              await move(x)
            }
        } finally {
          await page.mouse.up()
        }
        const value = Number(await range.inputValue())
        const pair = await nativePair(irodori, id, revision)
        const diagnostics = await page.evaluate(() => window.irodori.getPreviewDiagnostics())
        const timing = await trace.evaluate((stop) => stop())
        const receipt = await ipc.evaluate((o) => o.read())
        const { stacks, conversions, timeline, reopen } = await jobs.evaluate((read) => read(false))
        const releases = timeline.filter((t) => t.kind === 'released-fit').length
        const route =
          timing.final !== undefined
            ? 'draft'
            : diagnostics?.cacheHit
              ? 'cached native'
              : 'native only'
        info.annotations.push({
          type: 'fit-handoff',
          description: JSON.stringify({
            index,
            value,
            ...timing,
            route,
            cacheHit: diagnostics?.cacheHit,
            serial: receipt.saved[0],
            dispatched: receipt.dispatch.includes(timing.inputs),
            converted: receipt.converted.includes(timing.inputs),
            cancelled: receipt.dispatch.filter((n) => !receipt.converted.includes(n)),
            retired: receipt.retired,
            armed: receipt.armed,
            expired: receipt.expired,
            releases,
            pair,
            stacks,
            reopen,
            conversions: conversions.length,
          }),
        })
        expect(diagnostics?.revision).toBe(revision)
        expect(timing.inputs).toBeGreaterThan(0)
        expect(timing.up).toBeGreaterThan(0)
        expect(timing.last).toBeGreaterThan(0)
        expect(timing.normal).toBeDefined()
        expect(timing.stale).toBe(0)
        expect(timing.blank).toBe(0)
        expect(receipt.saved).toEqual([timing.inputs])
        expect(receipt.expired).toBe(0)
        expect(receipt.retired).toBeGreaterThan(0)
        expect(releases).toBeGreaterThan(0)
        const saved = await history()
        expect(saved.cursor).toBe(initial.cursor + 1)
        expect(saved.settings).toEqual({ ...initial.settings, exposureEv: value })
        expect(pair.pixels).not.toBe(original.pixels)
        expect(pair.graph).not.toBe(original.graph)
        if (index === 0) {
          first = pair
          firstValue = value
        } else if (index === 1) {
          expect(value).toBe(firstValue)
          expect(pair).toEqual(first)
        } else {
          expect(value).not.toBe(firstValue)
          expect(pair.pixels).not.toBe(first!.pixels)
          expect(pair.graph).not.toBe(first!.graph)
        }
      } finally {
        await trace.evaluate((stop) => stop())
        await ipc.evaluate((o) => o.close())
        await jobs.evaluate((read) => read())
      }
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      expect(await nativePair(irodori, id, revision + 1)).toEqual(original)
      expect((await history()).settings).toEqual(initial.settings)
    }
  },
)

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

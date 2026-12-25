import { expect, type TestInfo } from '@playwright/test'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { DesktopSession } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { openInspectorTool } from './inspector.helpers'
import { fitPaint } from './fit-paint.helpers'
import {
  nativeDelivery,
  provisionalFeedback,
  type Destination,
  type TrustedPoint,
} from './provisional-feedback.helpers'
import { observeFitDraftPixels } from './fit-draft-pixels.helpers'
import { holdFitSetup } from './fit-release.helpers'
import { rawTimeline } from './raw-timeline.helpers'
import type { InteractiveFit } from '../src/shared/edited-view'

type DesktopWindow = Pick<DesktopSession, 'app' | 'page'>
type Preparation = 'cold' | 'automatic' | 'disk' | 'gpu' | 'late'
type Order = 'ack-first' | 'paint-first'
export interface ProvisionalScenario {
  preparation: Preparation
  temperature?: boolean
  duration: 0 | 50 | 100 | 250 | 3000
  order?: Order
  hold?: 'policy' | 'A-B-A' | 'A-B-C'
  intent?: 'pointer' | 'hover' | 'focus' | 'keyboard'
  ungated?: boolean
  cancel?: boolean
  interrupt?: 'resize' | 'switch' | 'external' | 'device-loss'
}

// Hold delivery, never submission. A new request must still be able to
// cancel its predecessor, even in the middle of a controlled reversal.
async function intercept(
  { app }: DesktopWindow,
  id: string,
  scenario: ProvisionalScenario,
  native: import('@playwright/test').JSHandle<ReturnType<typeof nativeDelivery>>,
) {
  return app.evaluateHandle(
    ({ ipcMain, app }, { id, scenario, native }) => {
      type Handler = (...args: unknown[]) => Promise<unknown>
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const restore = new Map<string, Handler>()
      const wrap = (
        name: string,
        action: (original: Handler, args: unknown[]) => Promise<unknown>,
      ) => {
        const original = handlers.get(name)!
        restore.set(name, original)
        handlers.set(name, (...args) => action(original, args))
      }
      const gate = () => {
        let open!: () => void
        const wait = new Promise<void>((resolve) => {
          open = resolve
        })
        return { open, wait }
      }
      const disk = gate(),
        converted = gate(),
        delivery = gate(),
        save = gate()
      let accepted = false,
        requests = 0,
        writes = 0,
        diskHit = false
      const frames: {
        serial: number
        original: boolean
        bytes: number
        ms: number
        bins?: number[][]
      }[] = []
      let firstRequest: unknown
      let sourceOnly = false
      let peakKiB = 0
      const sample = setInterval(() => {
        peakKiB = Math.max(
          peakKiB,
          app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
        )
      }, 100)
      wrap('preview:hdr', async (original, args) => {
        if (args[1] !== id) return original(...args)
        if (++requests === 1) {
          firstRequest = args[2]
          sourceOnly = !!(args[7] as { displayed?: true } | undefined)?.displayed
        }
        return scenario.ungated ? original(...args) : native.deliver(() => original(...args))
      })
      wrap('preview:edited-view', async (original, args) => {
        const reply = await original(...args)
        if ((args[1] as { photoId: string }).photoId === id && reply && !args[2]) {
          diskHit = true
          if (scenario.preparation === 'late') await disk.wait
        }
        return reply
      })
      wrap('preview:edit-fit', async (original, args) => {
        const start = performance.now()
        const frame = (await original(...args)) as InteractiveFit | null
        frames.push({
          serial: (args[2] as { serial: number }).serial,
          original: args[1] === firstRequest && frame?.requestId === firstRequest,
          bytes: frame?.pixels.byteLength ?? 0,
          ms: performance.now() - start,
          bins: frame?.histogram?.rgb,
        })
        converted.open()
        if (scenario.order === 'ack-first') await delivery.wait
        return frame
      })
      wrap('edits:update', async (original, args) => {
        if (args[1] !== id) return original(...args)
        writes++
        if (scenario.order === 'ack-first' && !scenario.hold) await converted.wait
        if (scenario.order === 'paint-first') await save.wait
        const result = await original(...args)
        accepted = true
        return result
      })
      return {
        disk: disk.open,
        deliver: delivery.open,
        save: save.open,
        native: native.open,
        accepted: () => accepted,
        read: () => ({
          frames,
          requests,
          writes,
          diskHit,
          peakKiB,
          sourceOnly,
          held: native.held(),
        }),
        close() {
          clearInterval(sample)
          for (const g of [native, disk, converted, delivery, save]) g.open()
          for (const [name, handler] of restore) handlers.set(name, handler)
        },
      }
    },
    { id, scenario, native },
  )
}

type Photo = { id: string; filename: string }
const select = ({ page }: DesktopWindow, name: string) =>
  page.getByRole('button', { name: `Select ${name}`, exact: true })
async function prepare(session: DesktopSession, photo: Photo, preparation: Preparation) {
  if (preparation === 'cold') return session.restart(true)
  if (preparation === 'gpu') {
    const main = session.page.getByTestId('main-preview')
    await select(session, photo.filename).click()
    await expect(main).toHaveAttribute('aria-label', photo.filename)
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    await expect(main).toHaveAttribute('data-quality', 'normal')
    await select(session, 'alpine-lake.jpg').click()
    await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
    return session
  }
  const views = join(session.userDataDir, 'folder-library-v1/cache/previews/edited-views')
  await expect
    .poll(
      async () =>
        (await readdir(views).catch(() => [])).some(
          (name) => name.startsWith(photo.id + '-') && name.endsWith('.fit16'),
        ),
      { timeout: 15000 },
    )
    .toBe(true)
  return preparation === 'disk' ? session.restart() : session
}

async function traceSelection(
  win: DesktopWindow,
  photo: Photo,
  revision: number,
  scenario: ProvisionalScenario,
) {
  const { page } = win
  const { temperature, cancel } = scenario
  const slider = page.getByRole('slider', {
    name: temperature ? 'Temperature' : 'Exposure',
    exact: true,
  })
  const witness = await page.evaluateHandle(fitPaint)
  const observer = await page.evaluateHandle(provisionalFeedback)
  const trace = await select(win, photo.filename).evaluateHandle(
    async (button, { witness, observer, id, revision, temperature, cancel }) => {
      const range = () =>
        Array.from(
          document.querySelectorAll<HTMLLabelElement>('[data-testid="adjustments-panel"] label'),
        ).find((l) => l.textContent === (temperature ? 'Temperature' : 'Exposure'))?.control as
          HTMLInputElement | undefined
      let generation = String((await window.irodori.getDisplayState()).generation)
      const generations = [generation]
      const stopDisplay = window.irodori.onDisplayState((target) => {
        if (String(target.generation) === generation) return
        generation = String(target.generation)
        generations.push(generation)
      })
      const unexpected = new Set<string>()
      const states: { at: number; state: string }[] = []
      const events: TrustedPoint[] = []
      const start = performance.now()
      const now = () => performance.now() - start
      let up: number | undefined,
        down: number | undefined,
        first: number | undefined,
        ready: number | undefined
      let receipt: ReturnType<typeof witness.surfaces>[number] | undefined
      let via: string | undefined, offer: number | undefined, adopted: number | undefined
      let dispatch: number | undefined, intent: number | undefined
      let raf = 0
      // On a deliberate switch to a raster the painted canvas is re-keyed
      // as bitmap-handoff. Retain the source of that exact DOM node, not
      // the selected ID (which would also bless a wrong-photo handoff).
      const bitmapSources = new WeakMap<Element, string>()
      const rasterTargets = new WeakMap<Element, { serial: string; generation: string }>()
      const bitmapObserver = new MutationObserver((records) => {
        for (const record of records) {
          const source = record.oldValue?.match(/^irodori-photo:\/\/library\/([^/]+)\//)?.[1]
          if (source && record.target instanceof HTMLCanvasElement)
            bitmapSources.set(record.target, source)
        }
      })
      // The viewport itself can remount on intentional navigation.
      bitmapObserver.observe(document.documentElement, {
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['data-src'],
      })
      let wrongBeforeFirst = 0
      const uploads: { at: number; ms: number; bytes: number }[] = []
      const write = GPUQueue.prototype.writeTexture
      GPUQueue.prototype.writeTexture = function (...args) {
        const at = now()
        const result = Reflect.apply(write, this, args)
        if (events.length && args[0].texture.format === 'rgba16float')
          uploads.push({ at, ms: now() - at, bytes: args[1].byteLength })
        return result
      }
      // The recovery readback is a fenced RGBA16F source, not a ColorSync
      // screenshot. Check the center and the three projected paths separately.
      const maps = new Map<string, Promise<string>>()
      const map = GPUBuffer.prototype.getMappedRange
      const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join('')
      GPUBuffer.prototype.getMappedRange = function (...args) {
        const buffer = Reflect.apply(map, this, args)
        if (up !== undefined && this.label === 'irodori-hdr-recovery-readback') {
          const c = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
          const pitch = Math.ceil((c.width * 8) / 256) * 256
          if (c.width >= 600 && c.height >= 368 && buffer.byteLength === pitch * c.height) {
            const bytes = new Uint8Array(600 * 368 * 8)
            for (let y = 0; y < 368; y++)
              bytes.set(
                new Uint8Array(
                  buffer,
                  (Math.floor(c.height / 2) - 184 + y) * pitch +
                    (Math.floor(c.width / 2) - 300) * 8,
                  600 * 8,
                ),
                y * 600 * 8,
              )
            maps.set(c.dataset.normalCanvasSubmittedSerial!, hash(bytes))
          }
        }
        return buffer
      }
      let curvePaths: string[] | undefined
      const stop = window.irodori.onInteractiveFit(
        (f) => {
          if (
            f.photoId === id &&
            f.revision === revision &&
            f.editable &&
            String(f.target.generation) === generation
          )
            offer = now()
        },
        (source) => {
          if (
            source.photoId === id &&
            source.revision === revision &&
            String(source.target.generation) === generation
          )
            adopted ??= now()
        },
      )
      const input = (e: Event) => {
        if (e.isTrusted && e.target === range()) {
          curvePaths = undefined
          events.push({ at: now(), value: (e.target as HTMLInputElement).valueAsNumber })
        }
      }
      const pressed = (e: Event) => {
        if (e.target === range()) down = now()
      }
      const released = () => {
        if (down !== undefined) up = now()
      }
      window.addEventListener('input', input, true)
      window.addEventListener('pointerdown', pressed, true)
      window.addEventListener('pointerup', released, true)
      let interrupted = false
      const currentGeometry = () => {
        const viewport = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
        const { clientWidth: w, clientHeight: h } = viewport
        return [
          w,
          h,
          Math.round(w * devicePixelRatio),
          Math.round(h * devicePixelRatio),
          devicePixelRatio,
        ].join(':')
      }
      let destination: Destination | undefined,
        external = false
      let device: GPUDevice | undefined
      // Take the pre-click snapshot through the same receipt reader as every
      // later frame. Otherwise adding a generation to an unchanged JPEG on
      // the first tick alone turns a held outgoing draw into a stale one.
      const readSurfaces = () => {
        const frames = witness.surfaces()
        for (const f of frames) {
          // Both sRGB raster presenters publish a draw serial. The initial
          // 2D draw can become the bitmap handoff before WebGL is editable.
          // Bind the live target once per draw; never relabel held pixels
          // on a later display change. Also verify the workspace below.
          const backend = f.element.dataset.backend
          if ((backend === 'webgl2' || backend === 'canvas2d') && !f.generation) {
            const previousTarget = rasterTargets.get(f.element)
            if (previousTarget?.serial !== f.serial)
              rasterTargets.set(f.element, { serial: f.serial, generation })
            f.generation = rasterTargets.get(f.element)!.generation
            f.completed = Number(f.serial) > 0
          }
          if (!f.source && f.element.dataset.testid === 'bitmap-handoff')
            f.source = bitmapSources.get(f.element) ?? ''
          if (!f.source && f.element instanceof HTMLImageElement)
            f.source =
              f.element.currentSrc.match(/^irodori-photo:\/\/library\/([^/]+)\//)?.[1] ?? ''
        }
        return frames
      }
      const previous = readSurfaces()
      const tick = () => {
        const at = now()
        const frames = readSurfaces()
        if (first !== undefined && states.length < 40) {
          const d = document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.dataset
          const state = [
            range()?.disabled,
            d?.editing,
            d?.gesturing,
            d?.presentedSettingsRevision,
            d?.textureDrawStage,
            frames.map((f) => `${f.via}:${f.revision}`).join(','),
          ].join('/')
          if (states.at(-1)?.state !== state) states.push({ at, state })
        }
        const request = Number(
          document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.dataset
            .sourceRequestStartedAt,
        )
        if (request >= start) dispatch ??= request - start
        if (
          first === undefined &&
          frames.some(
            (f) => witness.classify(previous, f, id, String(revision), generation) === 'stale',
          )
        )
          wrongBeforeFirst++
        const surface = frames.find(
          (f) => f.source === id && f.generation === generation && f.completed,
        )
        const canvas = document.querySelector<HTMLCanvasElement>('[data-fit-edit]')
        const visible = canvas && witness.visible(canvas)
        if (
          first === undefined &&
          surface?.revision === String(revision) &&
          receipt &&
          witness.same(receipt, surface)
        ) {
          via = surface.via
          first = at
          device = (surface.element as HTMLCanvasElement)
            .getContext('webgpu')
            ?.getConfiguration()?.device
        }
        if (first !== undefined && ready === undefined && range()?.disabled === false) ready = at
        if (first !== undefined) {
          for (const f of frames)
            if (
              f.source === destination?.source
                ? f.revision !== String(destination.revision) ||
                  f.generation !== destination.generation ||
                  f.geometry !== destination.geometry ||
                  !f.completed
                : f.source !== id || f.generation !== generation
            ) {
              unexpected.add(
                [
                  f.element.dataset.testid,
                  f.source === id ? 'selected' : f.source ? 'other' : 'unknown',
                  f.generation,
                  generation,
                  f.revision,
                  f.geometry,
                  destination?.geometry,
                  f.completed,
                  f.element.dataset.editing,
                  f.element.dataset.backend,
                ].join('/'),
              )
            }
          const edit = visible ? JSON.parse(canvas.dataset.fitEdit!) : undefined
          const point = observer.sample(
            at,
            events,
            frames,
            edit && {
              source: edit.photoId,
              revision: edit.revision,
              generation: canvas!.dataset.targetGeneration,
              serial: edit.serial,
              value: temperature ? edit.whiteBalance?.kelvin : edit.exposureEv,
            },
            {
              photo: id,
              generation,
              revision,
              released: up !== undefined,
              cancelled: !!cancel,
              interrupted,
              destination,
              external,
            },
            witness.same,
          )
          if (point && point === events.at(-1)) {
            const graph = document.querySelector('[data-preview-samples]')
            const paths = graph?.querySelectorAll('svg[data-animating="false"] path[d]')
            if (graph && witness.visible(graph) && paths?.length === 3)
              curvePaths = Array.from(paths, (p) => p.getAttribute('d')!)
          }
        }
        receipt = surface
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      ;(button as HTMLButtonElement).click()
      return {
        offered: () => offer !== undefined,
        markIntent: () => {
          intent = now()
        },
        interrupt: (next?: { id: string; revision: number }, otherEdit = false) => {
          interrupted = true
          external = otherEdit
          if (next)
            destination = {
              source: next.id,
              revision: next.revision,
              generation,
              geometry: currentGeometry(),
            }
        },
        settle: (source: string, expected: number) => {
          destination = { source, revision: expected, generation, geometry: currentGeometry() }
        },
        loseDevice: async () => {
          if (!device) throw Error('No active Fit device')
          device.destroy()
          await device.lost
        },
        confirmed: () => first !== undefined,
        enabled: () => ready !== undefined,
        feedback: () => observer.draftReady(events) && !!curvePaths,
        read: async () => ({
          events,
          via,
          offer,
          first,
          ready,
          up,
          down,
          ...observer.read(now()),
          wrongBeforeFirst,
          unexpected: [...unexpected],
          generations,
          states,
          adopted,
          dispatch,
          intent,
          curvePaths,
          uploads,
          pixels: await maps.get(
            document.querySelector<HTMLElement>('[data-testid="main-preview"]')!.dataset
              .completedEditSerial!,
          ),
          histogram: await hash(
            new TextEncoder().encode(
              Array.from(document.querySelectorAll('#histogram svg[role="slider"] path[d]'), (p) =>
                p.getAttribute('d'),
              ).join(';'),
            ),
          ),
          start,
        }),
        close() {
          GPUQueue.prototype.writeTexture = write
          GPUBuffer.prototype.getMappedRange = map
          bitmapObserver.disconnect()
          stopDisplay()
          stop()
          cancelAnimationFrame(raf)
          window.removeEventListener('input', input, true)
          window.removeEventListener('pointerdown', pressed, true)
          window.removeEventListener('pointerup', released, true)
        },
      }
    },
    { witness, observer, id: photo.id, revision, temperature, cancel },
  )
  await witness.dispose()
  await observer.dispose()
  return { trace, slider }
}

export async function provisionalEdit(
  session: DesktopSession,
  photo: Photo,
  revision: number,
  scenario: ProvisionalScenario,
  info: TestInfo,
) {
  const win = await prepare(session, photo, scenario.preparation)
  const { page, app } = win
  await setEditorContentSize(app, page, 1440, 900)
  const main = page.getByTestId('main-preview')
  await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
  await openInspectorTool(page, scenario.temperature ? 'Color' : 'Light')
  await focusPreviewWindow(app, page)
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
  const prior = await history()
  expect(prior.revision).toBe(revision)
  const button = select(win, photo.filename)
  const tab = page.getByRole('tab', { name: scenario.temperature ? 'Color' : 'Light', exact: true })
  if (scenario.intent === 'hover') await tab.hover()
  else await button.hover()
  if (scenario.intent === 'focus') await tab.focus()
  else await button.focus()
  const barrier = await app.evaluateHandle(nativeDelivery)
  const ipc = await intercept(win, photo.id, scenario, barrier)
  const jobs = await rawTimeline(app, photo.id, true)
  let gate: Awaited<ReturnType<typeof holdFitSetup>> | undefined
  const draft =
    scenario.order && !scenario.interrupt
      ? await page.evaluateHandle(observeFitDraftPixels)
      : undefined
  try {
    const { trace, slider } = await traceSelection(win, photo, revision, scenario)
    const until = async (
      field: 'offered' | 'confirmed' | 'enabled' | 'feedback',
      timeout = 4000,
    ) => {
      try {
        await page.waitForFunction(({ t, field }) => t[field](), { t: trace, field }, { timeout })
        return true
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error
        return false
      }
    }
    try {
      if (scenario.preparation === 'late') {
        const offered = await until('offered')
        await ipc.evaluate((o) => o.disk())
        expect(offered).toBe(true)
      }
      expect(await until('confirmed', 10000), 'No confirmed first view').toBe(true)
      if (scenario.intent === 'pointer' || scenario.intent === 'keyboard') {
        await trace.evaluate((t) => t.markIntent())
        if (scenario.intent === 'pointer') await tab.hover()
        else {
          await tab.focus()
          await page.keyboard.press('Tab')
        }
      }
      const enabled = await until('enabled')
      if (!enabled) {
        const { first, via, offer, dispatch, adopted, blank, stale } = await trace.evaluate((t) =>
          t.read(),
        )
        info.annotations.push({
          type: 'provisional',
          description: JSON.stringify({
            scenario,
            first,
            via,
            offer,
            dispatch,
            adopted,
            blank,
            stale,
            refused: true,
          }),
        })
      }
      expect(enabled, 'No editable linear source while native was held').toBe(true)
      await slider.scrollIntoViewIfNeeded()
      const box = (await slider.boundingBox())!
      const y = box.y + box.height / 2
      const { duration } = scenario
      if (scenario.hold) gate = await holdFitSetup(app, scenario.hold === 'policy')
      if (gate && scenario.hold !== 'policy') {
        const x = box.x + box.width * 0.63
        await page.mouse.move(x, y)
        await page.mouse.down()
        try {
          // The worker has been issued A#1; its receipt cannot reach the
          // service until after release. B#2 is replaceable by A#3 or C#3.
          await expect
            .poll(() => gate!.evaluate((g) => g.state().started), { intervals: [5, 10, 20] })
            .toBe(true)
          await page.mouse.move(box.x + box.width * 0.55, y)
          await page.mouse.move(scenario.hold === 'A-B-A' ? x : box.x + box.width * 0.68, y)
          if (scenario.cancel) await page.keyboard.press('Escape')
        } finally {
          await page.mouse.up()
        }
      } else if (!duration) await page.mouse.click(box.x + box.width * 0.63, y)
      else {
        await page.mouse.move(box.x + box.width * 0.53, y)
        const start = performance.now()
        await page.mouse.down()
        try {
          const steps = duration === 3000 ? 6 : 4
          for (let i = 1; i < steps; i++) {
            await wait(Math.max(0, start + (duration * i) / steps - performance.now()))
            await page.mouse.move(box.x + box.width * (0.53 + i * 0.03), y)
          }
          await wait(Math.max(0, start + duration - performance.now()))
          if (scenario.cancel) await page.keyboard.press('Escape')
        } finally {
          await page.mouse.up()
        }
      }
      if (gate) {
        if (scenario.order === 'ack-first' && !scenario.cancel) {
          await expect
            .poll(() => ipc.evaluate((o) => o.accepted()), { intervals: [5, 10, 20] })
            .toBe(true)
          expect((await history()).revision).toBe(revision + 1)
        }
        if (scenario.hold === 'policy') {
          expect(await gate.evaluate((g) => g.state().pending)).toBe(true)
          expect((await ipc.evaluate((o) => o.read())).frames).toEqual([])
        }
        await gate.evaluate((g) => g.release())
      }
      if (scenario.order === 'ack-first' && !scenario.cancel) {
        await expect.poll(() => ipc.evaluate((o) => o.accepted())).toBe(true)
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
        if (scenario.interrupt) {
          const saved = await history()
          expect(saved.revision).toBe(revision + 1)
          const { frames } = await ipc.evaluate((o) => o.read())
          expect(frames.at(-1)?.bytes).toBeGreaterThan(0)
          const other =
            scenario.interrupt === 'switch'
              ? await page.evaluate(async () => {
                  const id = (await window.irodori.listPhotos()).photos.find(
                    (p) => p.filename === 'alpine-lake.jpg',
                  )!.id
                  return { id, revision: (await window.irodori.getEdits(id)).revision }
                })
              : undefined
          await trace.evaluate((t, [id, external]) => t.interrupt(id, external), [
            other,
            scenario.interrupt === 'external',
          ] as const)
          if (scenario.interrupt === 'resize') await setEditorContentSize(app, page, 1260, 810)
          if (scenario.interrupt === 'switch') await select(win, 'alpine-lake.jpg').click()
          if (scenario.interrupt === 'external')
            await page.evaluate(
              ({ id, rev }) => window.irodori.updateEdits(id, { contrast: 39 }, rev),
              { id: photo.id, rev: saved.revision },
            )
          if (scenario.interrupt === 'device-loss') await trace.evaluate((t) => t.loseDevice())
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          )
          await ipc.evaluate((o) => o.native())
          if (scenario.interrupt === 'switch')
            await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
          if (scenario.interrupt === 'device-loss') {
            const error = page.getByTestId('preview-gpu-error')
            await expect
              .poll(
                async () =>
                  (await error.isVisible()) ||
                  ((await main.getAttribute('data-editing')) === 'ready' &&
                    (await main.getAttribute('data-presented-settings-revision')) ===
                      String(saved.revision)),
                { timeout: 60000 },
              )
              .toBe(true)
            if (await error.isVisible()) {
              await expect(
                error.getByRole('button', { name: 'Retry GPU', exact: true }),
              ).toBeVisible()
              await expect(main).not.toHaveAttribute('data-editing', 'ready')
            } else {
              await expect(main).toBeVisible()
              await expect(main).toHaveAttribute('data-quality', 'normal')
              await expect(main).toHaveAttribute('data-backend', 'webgpu-hdr')
            }
          } else await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
          const recoveryError =
            scenario.interrupt === 'device-loss' &&
            (await page.getByTestId('preview-gpu-error').isVisible())
          if (!recoveryError) {
            const destination = other ?? {
              id: photo.id,
              revision: saved.revision + Number(scenario.interrupt === 'external'),
            }
            await expect(main).toHaveAttribute(
              'data-frame-geometry-revision',
              String(destination.revision),
              { timeout: 60000 },
            )
            if (!other)
              await expect(main).toHaveAttribute(
                'data-presented-settings-revision',
                String(destination.revision),
                { timeout: 60000 },
              )
            if (scenario.interrupt === 'resize')
              expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([1260, 810])
            await expect
              .poll(() =>
                page.evaluate(async ({ id, revision }) => {
                  const context = await window.irodori.getPhotoPresentationContext({
                    photoId: id,
                    expectedRevision: revision,
                  })
                  return (
                    context.photoId === id &&
                    context.revision === revision &&
                    context.frame.status === 'presented' &&
                    context.workspaceTarget.targetGeneration ===
                      (await window.irodori.getDisplayState()).generation
                  )
                }, destination),
              )
              .toBe(true)
            await trace.evaluate((t, d) => t.settle(d.id, d.revision), destination)
            await expect
              .poll(() => trace.evaluate(async (t) => (await t.read()).arrived))
              .toBe(true)
          }
          // The delayed conversion must arrive *after* the new owner has
          // painted, not while the transition is still allowed to be blank.
          await ipc.evaluate((o) => o.deliver())
          await page.evaluate(async () => {
            for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame)
          })
          await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
          const { stale, rollback, blank, renewedBlanks, unexpected, generations } =
            await trace.evaluate((t) => t.read())
          info.annotations.push({
            type: 'fit-interruption',
            description: JSON.stringify({
              scenario,
              stale,
              rollback,
              blank,
              renewedBlanks,
              unexpected,
              generations,
            }),
          })
          expect(stale, JSON.stringify(unexpected)).toBe(0)
          expect(rollback).toBe(0)
          expect(renewedBlanks).toBe(0)
          const current = await history()
          expect(current.cursor).toBe(prior.cursor + (scenario.interrupt === 'external' ? 2 : 1))
          return
        }
        await ipc.evaluate((o) => o.deliver())
      }
      const feedback = scenario.cancel ? false : await until('feedback')
      // Take all draft-specific evidence before opening the native barrier.
      // Keep measuring native even on a failed assertion, for fallback accounting.
      const before = await trace.evaluate((t) => t.read())
      const drawn = await draft?.evaluate((o) => o.read())
      if (!scenario.cancel && !scenario.ungated) {
        const occurrence = before.events.length
        const final = before.events.at(-1)
        const replies = await ipc.evaluate((o) => o.read())
        const frame = replies.frames.find((f) => f.serial === occurrence && f.original)
        expect
          .soft(feedback, 'No original-request draft with a visible graph before native')
          .toBe(true)
        expect.soft(final?.serial).toBe(occurrence)
        expect.soft(frame?.bytes).toBeGreaterThan(0)
        const bins = frame?.bins
        expect.soft(bins).toHaveLength(3)
        if (bins) {
          const max = Math.max(1, ...bins.flat())
          expect
            .soft(before.curvePaths)
            .toEqual(
              bins.map(
                (channel) =>
                  `M0,96 ${channel.map((n, i) => `L${(i * 256) / channel.length},${96 - (n / max) * 94}`).join(' ')} L255,96Z`,
              ),
            )
        }
        if (drawn) {
          const receipt = await jobs.evaluate(
            (read, n) => read(false).conversions.find((c) => c.serial === n),
            occurrence,
          )
          expect.soft(drawn.errors).toEqual([])
          expect.soft(drawn.hash).toMatch(/^[a-f0-9]{64}$/)
          expect.soft(drawn.hash).toBe(receipt?.hash)
        }
      }
      if (scenario.order === 'paint-first') {
        expect(await ipc.evaluate((o) => o.accepted())).toBe(false)
        await ipc.evaluate((o) => o.save())
      }
      await ipc.evaluate((o) => o.native())
      const finalRevision = scenario.cancel ? revision : revision + 1
      if (scenario.ungated) {
        const { writes } = await ipc.evaluate((o) => o.read())
        const { events, up, down, states, dispatch, adopted, ready, first, via } = before
        info.annotations.push({
          type: 'ungated-release',
          description: JSON.stringify({
            scenario,
            writes,
            states,
            events,
            up,
            down,
            dispatch,
            adopted,
            ready,
            first,
            via,
          }),
        })
      }
      await expect(main).toHaveAttribute(
        'data-presented-settings-revision',
        String(finalRevision),
        {
          timeout: 60000,
        },
      )
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      await expect(main).toHaveAttribute('data-quality', 'normal')
      await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
      await expect(page.locator('[data-samples="65536"]')).toHaveAttribute('data-pending', 'false')
      await expect(
        page.locator('#histogram svg[role="slider"][data-animating="false"] path[d]'),
      ).toHaveCount(3)
      const { start, ...timing } = await trace.evaluate((t) => t.read())
      const native = await main.evaluate(
        (c, t) => Number(c.dataset.nativeEditingReadyAt) - t,
        start,
      )
      const { frames, ...transport } = await ipc.evaluate((o) => o.read())
      const { conversions, timeline } = await jobs.evaluate((read) => read(false))
      info.annotations.push({
        type: 'provisional',
        description: JSON.stringify({
          scenario,
          ...timing,
          curvePaths: undefined,
          drawn,
          ...transport,
          conversions,
          timeline,
          native,
          feedback,
          frames: frames.map(({ serial, bytes, ms, original }) => ({
            serial,
            bytes,
            ms,
            original,
          })),
        }),
      })
      const { events, up, down, via, rollback, stale } = timing
      expect(events.length).toBeGreaterThan(0)
      if (scenario.hold?.startsWith('A-B-')) {
        expect(events).toHaveLength(3)
        expect(events[0].value).not.toBe(events[1].value)
        expect(events[0].value === events[2].value).toBe(scenario.hold === 'A-B-A')
      }
      expect(up).toBeGreaterThanOrEqual(down!)
      expect(native).toBeGreaterThan(up!)
      expect(timing.pixels).toMatch(/^[a-f0-9]{64}$/)
      expect(timing.wrongBeforeFirst).toBe(0)
      expect(timing.blank).toBe(0)
      expect(stale).toBe(0)
      if (scenario.preparation === 'cold') expect(via).toBe('interactive-fit')
      else if (scenario.preparation === 'gpu') expect(via).toBe('gpu')
      else {
        expect(transport.diskHit).toBe(true)
        expect(via).toBe('fit-cache')
      }
      if (scenario.cancel) {
        expect(await history()).toEqual(prior)
        expect(transport.writes).toBe(0)
        return
      }
      expect(rollback, 'An accepted change returned to the old revision').toBe(0)
      const final = events.at(-1)!
      expect(transport.writes).toBe(1)
      const current = await history()
      expect(current.revision).toBe(revision + 1)
      expect(current.cursor).toBe(prior.cursor + 1)
      expect(current.settings.maskStack).toEqual(prior.settings.maskStack)
      if (scenario.temperature)
        expect(current.settings.whiteBalance).toMatchObject({ kelvin: final.value })
      else expect(current.settings.exposureEv).toBe(final.value)
      const undone = await page.evaluate(({ id, rev }) => window.irodori.undoEdit(id, rev), {
        id: photo.id,
        rev: current.revision,
      })
      expect(undone.settings).toEqual(prior.settings)
    } finally {
      await trace.evaluate((t) => t.close())
      await trace.dispose()
    }
  } finally {
    await barrier.evaluate((g) => g.open())
    await gate?.evaluate((g) => g.close())
    await gate?.dispose()
    await draft?.evaluate((o) => o.close())
    await draft?.dispose()
    await jobs.evaluate((stop) => stop())
    await jobs.dispose()
    await ipc.evaluate((o) => o.close())
    await ipc.dispose()
    await barrier.dispose()
  }
}

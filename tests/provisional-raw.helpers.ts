import { expect, type TestInfo } from '@playwright/test'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { DesktopSession } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { openInspectorTool } from './inspector.helpers'
import { fitPaint } from './fit-paint.helpers'
import type { InteractiveFit } from '../src/shared/edited-view'

type DesktopWindow = Pick<DesktopSession, 'app' | 'page'>
type Preparation = 'cold' | 'automatic' | 'disk' | 'gpu' | 'late'
type Order = 'ack-first' | 'paint-first'
export interface ProvisionalScenario {
  preparation: Preparation
  temperature?: boolean
  duration: 0 | 50 | 100 | 250 | 3000
  order?: Order
  cancel?: boolean
  interrupt?: 'resize' | 'switch' | 'external' | 'device-loss'
}

// Hold the native reply, not the physical Fit or the input. In the two
// controlled orders only, let the real final conversion finish before
// committing. Delay either its IPC delivery or the local write, never up.
async function intercept({ app }: DesktopWindow, id: string, scenario: ProvisionalScenario) {
  return app.evaluateHandle(
    ({ ipcMain, app }, { id, scenario }) => {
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
      const native = gate(),
        disk = gate(),
        converted = gate(),
        delivery = gate(),
        save = gate()
      let accepted = false,
        requests = 0,
        writes = 0,
        diskHit = false
      const frames: { serial: number; bytes: number; ms: number; bins?: number[][] }[] = []
      // Observe the actual child-process boundary, including the time spent
      // delivering the frame. Never serialize or retain the pixel plane here.
      type Child = import('node:child_process').ChildProcess
      const prototype = process.getBuiltinModule('child_process')!.ChildProcess.prototype
      const send = prototype.send
      const watching = new Set<Child>()
      const pending = new Map<string, { serial: number; start: number; file: boolean }>()
      const conversions: {
        serial: number
        file: boolean
        ms: number
        memoryBytes: number
        hash?: string
        stages?: Record<string, number>
      }[] = []
      const received = (e: {
        type: string
        id: string
        progress?: { sha256?: string; pixels?: Uint8Array; timings?: Record<string, number> }
      }) => {
        if (e.type !== 'retargeted-fit') return
        const job = pending.get(e.id)
        if (!job) return
        pending.delete(e.id)
        conversions.push({
          serial: job.serial,
          file: job.file,
          ms: performance.now() - job.start,
          memoryBytes: e.progress?.pixels?.byteLength ?? 0,
          hash: e.progress?.sha256,
          stages: e.progress?.timings,
        })
      }
      prototype.send = new Proxy(send, {
        apply(target, child: Child, args) {
          const message = args[0]
          if (message?.type === 'retarget-fit' && message.fit.edit) {
            if (!watching.has(child)) {
              watching.add(child)
              child.on('message', received)
            }
            pending.set(message.id, {
              serial: message.fit.edit.serial,
              start: performance.now(),
              file: !!message.output,
            })
          }
          return Reflect.apply(target, child, args)
        },
      })
      let peakKiB = 0
      const sample = setInterval(() => {
        peakKiB = Math.max(
          peakKiB,
          app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
        )
      }, 100)
      wrap('preview:hdr', async (original, args) => {
        if (args[1] !== id) return original(...args)
        const first = ++requests === 1
        if (!first && scenario.order) await native.wait
        const reply = await original(...args)
        if (first) await native.wait
        return reply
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
        if (scenario.order === 'ack-first') await converted.wait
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
        read: () => ({ frames, requests, writes, diskHit, conversions, peakKiB }),
        close() {
          clearInterval(sample)
          prototype.send = send
          for (const child of watching) child.off('message', received)
          for (const g of [native, disk, converted, delivery, save]) g.open()
          for (const [name, handler] of restore) handlers.set(name, handler)
        },
      }
    },
    { id, scenario },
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
  temperature: boolean,
) {
  const { page } = win
  const slider = page.getByRole('slider', {
    name: temperature ? 'Temperature' : 'Exposure',
    exact: true,
  })
  const witness = await page.evaluateHandle(fitPaint)
  const trace = await select(win, photo.filename).evaluateHandle(
    async (button, { witness, id, revision, temperature }) => {
      const range = () =>
        Array.from(
          document.querySelectorAll<HTMLLabelElement>('[data-testid="adjustments-panel"] label'),
        ).find((l) => l.textContent === (temperature ? 'Temperature' : 'Exposure'))?.control as
          HTMLInputElement | undefined
      const generation = String((await window.irodori.getDisplayState()).generation)
      const events: { at: number; value: number; paint?: number; serial?: number }[] = []
      const start = performance.now()
      const now = () => performance.now() - start
      let up: number | undefined,
        down: number | undefined,
        first: number | undefined,
        ready: number | undefined
      let receipt: ReturnType<typeof witness.surfaces>[number] | undefined
      let via: string | undefined, offer: number | undefined, replacement: number | undefined
      let stale = 0,
        rollback = 0,
        blank = 0,
        raf = 0
      const seen = new Set<number>()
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
      const stop = window.irodori.onInteractiveFit((f) => {
        if (
          f.photoId === id &&
          f.revision === revision &&
          f.editable &&
          String(f.target.generation) === generation
        )
          offer = now()
      })
      const input = (e: Event) => {
        if (e.isTrusted && e.target === range())
          events.push({ at: now(), value: (e.target as HTMLInputElement).valueAsNumber })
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
      let device: GPUDevice | undefined
      const tick = () => {
        const at = now()
        const frames = witness.surfaces()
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
        const final = events.at(-1)
        if (visible) {
          const edit = JSON.parse(canvas.dataset.fitEdit!)
          const value = temperature ? edit.whiteBalance?.kelvin : edit.exposureEv
          const event = events.find((e) => e.value === value)
          if (
            interrupted ||
            !event ||
            edit.photoId !== id ||
            edit.revision !== revision ||
            !edit.serial ||
            canvas.dataset.targetGeneration !== generation
          )
            stale++
          else {
            if (final?.paint !== undefined && final !== event) rollback++
            // The edit canvas is published only after the GPU queue fence.
            const paths = document.querySelectorAll<SVGPathElement>(
              '[data-preview-samples] svg path[d]',
            )
            if (!seen.has(edit.serial) && event.paint === undefined) {
              seen.add(edit.serial)
              event.paint = at
              event.serial = edit.serial
              curvePaths = undefined
            }
            if (
              event === final &&
              paths.length === 3 &&
              paths[0].ownerSVGElement?.dataset.animating === 'false'
            ) {
              curvePaths = Array.from(paths, (p) => p.getAttribute('d')!)
            }
          }
        } else if (surface && up !== undefined && final) {
          if (
            surface.revision === String(revision + 1) &&
            receipt &&
            witness.same(receipt, surface)
          )
            replacement ??= at
          if (
            (final.paint !== undefined || replacement !== undefined) &&
            surface.revision === String(revision)
          )
            rollback++
        } else if (up !== undefined && final && !frames.length) blank++
        receipt = surface
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      ;(button as HTMLButtonElement).click()
      return {
        offered: () => offer !== undefined,
        interrupt: () => {
          interrupted = true
        },
        loseDevice: async () => {
          if (!device) throw Error('No active Fit device')
          device.destroy()
          await device.lost
        },
        confirmed: () => first !== undefined,
        enabled: () => ready !== undefined,
        feedback: () => events.at(-1)?.paint !== undefined || replacement !== undefined,
        read: async () => ({
          events,
          via,
          offer,
          first,
          ready,
          up,
          down,
          stale,
          rollback,
          blank,
          replacement,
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
          stop()
          cancelAnimationFrame(raf)
          window.removeEventListener('input', input, true)
          window.removeEventListener('pointerdown', pressed, true)
          window.removeEventListener('pointerup', released, true)
        },
      }
    },
    { witness, id: photo.id, revision, temperature },
  )
  await witness.dispose()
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
  const ipc = await intercept(win, photo.id, scenario)
  const { trace, slider } = await traceSelection(win, photo, revision, !!scenario.temperature)
  const until = async (field: 'offered' | 'confirmed' | 'enabled' | 'feedback', timeout = 4000) => {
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
    const enabled = await until('enabled')
    if (!enabled) {
      const { first, via, offer } = await trace.evaluate((t) => t.read())
      info.annotations.push({
        type: 'provisional',
        description: JSON.stringify({ scenario, first, via, offer, refused: true }),
      })
    }
    expect(enabled, 'No editable linear source while native was held').toBe(true)
    await slider.scrollIntoViewIfNeeded()
    const box = (await slider.boundingBox())!
    const y = box.y + box.height / 2
    const { duration } = scenario
    if (!duration) await page.mouse.click(box.x + box.width * 0.63, y)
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
    if (scenario.order === 'ack-first') {
      await expect.poll(() => ipc.evaluate((o) => o.accepted())).toBe(true)
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      if (scenario.interrupt) {
        const saved = await history()
        expect(saved.revision).toBe(revision + 1)
        const { frames } = await ipc.evaluate((o) => o.read())
        expect(frames.at(-1)?.bytes).toBeGreaterThan(0)
        await trace.evaluate((t) => t.interrupt())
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
        await ipc.evaluate((o) => o.deliver())
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
        await ipc.evaluate((o) => o.native())
        if (scenario.interrupt === 'switch')
          await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
        if (scenario.interrupt !== 'device-loss')
          await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
        await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
        expect(await trace.evaluate((t) => t.read().then((r) => r.stale))).toBe(0)
        const current = await history()
        expect(current.cursor).toBe(prior.cursor + (scenario.interrupt === 'external' ? 2 : 1))
        return
      }
      await ipc.evaluate((o) => o.deliver())
    }
    const feedback = scenario.cancel ? false : await until('feedback')
    if (scenario.order === 'paint-first') {
      expect(await ipc.evaluate((o) => o.accepted())).toBe(false)
      await ipc.evaluate((o) => o.save())
    }
    await ipc.evaluate((o) => o.native())
    const finalRevision = scenario.cancel ? revision : revision + 1
    await expect(main).toHaveAttribute('data-presented-settings-revision', String(finalRevision), {
      timeout: 60000,
    })
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
    await expect(main).toHaveAttribute('data-quality', 'normal')
    await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
    await expect(page.locator('[data-samples="65536"]')).toHaveAttribute('data-pending', 'false')
    await expect(
      page.locator('#histogram svg[role="slider"][data-animating="false"] path[d]'),
    ).toHaveCount(3)
    const { curvePaths, start, ...timing } = await trace.evaluate((t) => t.read())
    const native = await main.evaluate((c, t) => Number(c.dataset.nativeEditingReadyAt) - t, start)
    const { frames, ...transport } = await ipc.evaluate((o) => o.read())
    info.annotations.push({
      type: 'provisional',
      description: JSON.stringify({
        scenario,
        ...timing,
        ...transport,
        native,
        feedback,
        frames: frames.map(({ serial, bytes, ms }) => ({ serial, bytes, ms })),
      }),
    })
    const { events, up, down, via, rollback, stale } = timing
    expect(events.length).toBeGreaterThan(0)
    expect(new Set(events.map((e) => e.value)).size).toBe(events.length)
    expect(up).toBeGreaterThanOrEqual(down!)
    expect(native).toBeGreaterThan(up!)
    expect(timing.pixels).toMatch(/^[a-f0-9]{64}$/)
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
    expect(feedback, 'No final paint before releasing the held native reply').toBe(true)
    expect(rollback, 'An accepted change returned to the old revision').toBe(0)
    const final = events.at(-1)!
    if (scenario.order) expect(final.paint).toBeDefined()
    if (final.serial !== undefined) {
      const bins = frames.find((f) => f.serial === final.serial)?.bins
      expect(bins).toHaveLength(3)
      const max = Math.max(1, ...bins!.flat())
      expect(curvePaths).toEqual(
        bins!.map(
          (channel) =>
            `M0,96 ${channel.map((n, i) => `L${(i * 256) / channel.length},${96 - (n / max) * 94}`).join(' ')} L255,96Z`,
        ),
      )
    }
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
    await ipc.evaluate((o) => o.close())
    await ipc.dispose()
  }
}

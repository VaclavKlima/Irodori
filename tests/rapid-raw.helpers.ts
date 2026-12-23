import { expect, type TestInfo } from '@playwright/test'
import type { DesktopSession } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { fitPaint } from './fit-paint.helpers'
import { setTimeout as wait } from 'node:timers/promises'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

type Selection = { id: string; filename: string }

// Measure a real overlap rather than inferring a restart from the start-up
// time. Child identifiers are scoped to this test, not system process IDs.
export async function interruptSavedFit(
  { app, page }: DesktopSession,
  photo: Selection,
  info: TestInfo,
  delay: number,
) {
  const probe = await app.evaluateHandle(({ ipcMain }, id) => {
    type Child = import('node:child_process').ChildProcess
    type Handler = (...args: unknown[]) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const hdr = handlers.get('preview:hdr')!
    const prototype = process.getBuiltinModule('child_process')!.ChildProcess.prototype
    const send = prototype.send
    const cleanup = new Map<Child, () => void>()
    const timeline: { child: number; kind: string; at: number }[] = []
    let foreground = 0
    handlers.set('preview:hdr', (...args) => {
      if (args[1] === id && !foreground) foreground = performance.now()
      return hdr(...args)
    })
    const index = new Map<Child, number>()
    const note = (child: Child, kind: string) =>
      timeline.push({ child: index.get(child)!, kind, at: performance.now() })
    prototype.send = new Proxy(send, {
      apply(target, child: Child, args) {
        if (child.spawnargs?.some((a) => a.endsWith('preview-worker.js'))) {
          if (!cleanup.has(child)) {
            index.set(child, index.size + 1)
            const receive = (message: { type: string }) => note(child, message.type)
            const exit = () => note(child, 'exit')
            child.on('message', receive)
            child.once('exit', exit)
            cleanup.set(child, () => {
              child.off('message', receive)
              child.off('exit', exit)
            })
          }
          note(child, args[0].type)
        }
        return Reflect.apply(target, child, args)
      },
    })
    return () => {
      prototype.send = send
      handlers.set('preview:hdr', hdr)
      for (const remove of cleanup.values()) remove()
      return { foreground, timeline: timeline.map((e) => ({ ...e, at: e.at - foreground })) }
    }
  }, photo.id)
  const witness = await page.evaluateHandle(fitPaint)
  let display: { first: number; via: string | undefined; start: number } | undefined
  let native: number | undefined
  try {
    await wait(delay)
    display = await page
      .getByRole('button', { name: `Select ${photo.filename}`, exact: true })
      .evaluate(
        async (button, { id, witness }) => {
          const generation = String((await window.irodori.getDisplayState()).generation)
          const previous = witness.surfaces()
          const start = performance.now()
          ;(button as HTMLButtonElement).click()
          let last: ReturnType<typeof witness.surfaces>[number] | undefined
          while (performance.now() - start < 15000) {
            await new Promise(requestAnimationFrame)
            const current = witness
              .surfaces()
              .find(
                (s) =>
                  s.completed && witness.classify(previous, s, id, '2', generation) === 'correct',
              )
            if (current && last && witness.same(last, current))
              return { first: performance.now() - start, via: current.via, start }
            last = current
          }
          throw Error('No matching foreground paint after the batch save.')
        },
        { id: photo.id, witness },
      )
    const main = page.getByTestId('main-preview')
    await expect(main).toHaveAttribute('aria-label', photo.filename)
    await expect(main).toHaveAttribute('data-presented-settings-revision', '2', { timeout: 60000 })
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    native = await main.evaluate(
      (c, start) => Number(c.dataset.nativeEditingReadyAt) - start,
      display.start,
    )
    expect(native).toBeGreaterThan(0)
  } finally {
    const { foreground, timeline } = await probe.evaluate((stop) => stop())
    await probe.dispose()
    await witness.dispose()
    info.annotations.push({
      type: 'foreground-interruption',
      description: JSON.stringify({ delay, display, native, timeline }),
    })
    expect(foreground).toBeGreaterThan(0)
  }
}

/** Separate from long-dwell navigation. A selection that ends before a new,
 * authorized paint is a miss, even if a useful frame arrives just afterwards. */
export async function rapidRaw(
  session: Pick<DesktopSession, 'page' | 'app'>,
  photos: Selection[],
  info: TestInfo,
  idleProfile?: string,
) {
  const { page, app } = session
  const select = (p: Selection) =>
    page.getByRole('button', { name: `Select ${p.filename}`, exact: true })
  const counts = await app.evaluateHandle(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const originals = new Map<string, Handler>()
    let enabled = false
    let stats = { starts: 0, releases: 0, predictions: 0, reads: 0, bytes: 0, speculative: 0 }
    for (const name of ['preview:hdr', 'preview:release', 'edits:recipe', 'preview:edited-view']) {
      const original = handlers.get(name)!
      originals.set(name, original)
      handlers.set(name, async (...args) => {
        const current = stats
        if (name === 'edits:recipe') {
          current.predictions++
          if (!enabled) return null
        }
        if (name === 'preview:hdr') current.starts++
        if (name === 'preview:release') current.releases++
        const result = await original(...args)
        if (name === 'preview:edited-view') {
          const bytes = (result as { pixels?: Uint8Array } | null)?.pixels?.byteLength ?? 0
          if (bytes) current.reads++
          current.bytes += bytes
          if (args[2]) current.speculative += bytes
        }
        return result
      })
    }
    return {
      reset(on: boolean) {
        enabled = on
        stats = { starts: 0, releases: 0, predictions: 0, reads: 0, bytes: 0, speculative: 0 }
      },
      read: () => stats,
      close() {
        for (const [name, fn] of originals) handlers.set(name, fn)
      },
    }
  })
  const quick = page.getByTestId('edited-view'),
    main = page.getByTestId('main-preview')
  const viewport = page.getByTestId('preview-viewport')
  const witness = await page.evaluateHandle(fitPaint)
  const measure = async (photo: Selection, interval: number) => {
    return select(photo).evaluate(
      async (button, { photo, interval, witness }) => {
        const display = await window.irodori.getDisplayState()
        const generation = String(display.generation)
        const { surfaces, timeline } = witness
        const previous = surfaces()
        const start = performance.now()
        const dwell = timeline(start, interval, previous, photo.id, '2', generation)
        ;(button as HTMLButtonElement).click()
        do {
          await new Promise(requestAnimationFrame)
        } while (dwell.sample(performance.now(), surfaces()))
        return {
          id: photo.id,
          interval,
          ...dwell.result(),
          start,
          generation,
          profile: [display.mode, display.colorSpace, display.peak, display.headroom],
        }
      },
      { photo, interval, witness },
    )
  }
  try {
    await setEditorContentSize(app, page, 1440, 900)
    const order = [1, 2, 3, 4, 5, 4, 3, 2, 1, 0]
    const modes = idleProfile ? ['automatic'] : ['cold', 'preseeded', 'warm', 'predicted']
    if (idleProfile) {
      await counts.evaluate((o) => o.reset(true))
      // The photographer leaves the edited set idle, without visiting a RAW.
      // The fixed interval is part of the workload on both builds.
      await wait(12000)
      const directory = join(idleProfile, 'folder-library-v1/cache/previews/edited-views')
      const entries = (
        await readdir(directory).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return []
          throw error
        })
      ).filter((name) => name.endsWith('.fit16') && photos.some((p) => name.startsWith(`${p.id}-`)))
      const files = await Promise.all(entries.map((name) => stat(join(directory, name))))
      const coverage = new Set(entries.map((name) => name.slice(0, 64))).size
      info.annotations.push({
        type: 'idle-work',
        description: JSON.stringify({
          ...(await counts.evaluate((o) => o.read())),
          coverage,
          files: entries.length,
          written: files.reduce((total, file) => total + file.size, 0),
        }),
      })
      expect
        .soft(coverage, 'No automatically generated views for the edited set')
        .toBeGreaterThan(0)
    }
    for (const mode of modes) {
      if (mode === 'preseeded') {
        // The cold reversal stopped at index zero. Do not select that
        // already-native photo again and wait for an obsolete quick canvas.
        for (const photo of [...photos.slice(1), photos[0]]) {
          await select(photo).evaluate((b) => (b as HTMLButtonElement).click())
          await page.waitForFunction(
            (id) => {
              const quick = document.querySelector<HTMLElement>('[data-testid="edited-view"]')
              const native = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
              const visible = (c: HTMLElement) =>
                c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
              return (
                (quick &&
                  visible(quick) &&
                  quick.dataset.photoId === id &&
                  quick.dataset.revision === '2') ||
                (native &&
                  visible(native) &&
                  native.dataset.presentedSourceIdentity?.includes(`/${id}/`) &&
                  native.dataset.presentedSettingsRevision === '2' &&
                  native.dataset.quality === 'normal')
              )
            },
            photo.id,
            { timeout: 15000 },
          )
        }
      }
      await counts.evaluate((o, on) => o.reset(on), mode === 'predicted' || !!idleProfile)
      const probes = []
      for (const [i, index] of order.entries())
        probes.push(await measure(photos[index], (1 + (i % 3)) * 100))
      const totals = await counts.evaluate((o) => o.read())
      await expect(main).toHaveAttribute('aria-label', photos[0].filename)
      await expect(main).toHaveAttribute('data-presented-settings-revision', '2', {
        timeout: 60000,
      })
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
      const nativeMs = await main.evaluate(
        (c, start) => Number(c.dataset.nativeEditingReadyAt) - start,
        probes.at(-1)!.start,
      )
      info.annotations.push({
        type: 'rapid-' + mode,
        description: JSON.stringify({ probes, totals, nativeMs }),
      })
      expect.soft(nativeMs).toBeGreaterThan(0)
      expect.soft(probes.every((p) => !p.stale)).toBe(true)
    }
    const [panels, bars] = await viewport.evaluate((c) => [
      innerWidth - c.clientWidth,
      innerHeight - c.clientHeight,
    ])
    const screen = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workAreaSize)
    const dpr = await page.evaluate(() => devicePixelRatio)
    info.annotations.push({
      type: 'screen-limit',
      description: JSON.stringify({ screen, dpr, panels, bars }),
    })
    // Measure real OS geometry. Never emulate a larger display or change
    // the editor's CSS to qualify the scaled path on a smaller panel.
    if (screen.width >= panels + 1537 && screen.height >= bars + 1024 && dpr === 2) {
      for (const [i, width] of [1536, 1537].entries()) {
        await setEditorContentSize(app, page, panels + width, bars + 1024)
        await expect
          .poll(() => viewport.evaluate((c) => [c.clientWidth, c.clientHeight]))
          .toEqual([width, 1024])
        await select(photos[i + 1]).click()
        await expect(quick).toBeVisible({ timeout: 15000 })
        await expect(quick).toHaveAttribute('data-scaled', String(width === 1537))
        await expect(quick).toHaveAttribute('data-cache', 'interactive-fit')
        await expect(quick).toHaveAttribute('data-photo-id', photos[i + 1].id)
        expect(
          await quick.evaluate((c: HTMLCanvasElement) => c.width * c.height * 8),
        ).toBeLessThanOrEqual(48 * 1024 ** 2)
        await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
        await expect(quick).toBeHidden()
      }
    }
    await page.getByLabel('Preview zoom', { exact: true }).selectOption('1')
    await expect(viewport).toHaveAttribute('data-scale', '1')
    await expect(quick).toBeHidden()
    await expect
      .poll(() => main.evaluate((c) => JSON.parse(c.dataset.presentedView ?? '{}').scale))
      .toBe(1)
  } finally {
    await witness.dispose()
    await counts.evaluate((o) => o.close())
    await counts.dispose()
  }
}

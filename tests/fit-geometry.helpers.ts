import { expect, type TestInfo } from '@playwright/test'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { EditHistory } from '../src/shared/edits'
import type { DesktopSession } from './electron.fixture'
import { holdNative } from './early-edit.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { openInspectorTool } from './inspector.helpers'

export async function checkCachedGeometry(
  irodori: DesktopSession,
  info: TestInfo,
  raw: { id: string; filename: string },
  saved: EditHistory,
  change: 'stable' | 'width' | 'Retina' | 'generation',
) {
  const { page, app } = irodori
  const revision = String(saved.revision)
  await openInspectorTool(page, 'Light')
  const views = join(irodori.userDataDir, 'folder-library-v1/cache/previews/edited-views')
  await expect
    .poll(
      async () =>
        (await readdir(views).catch(() => [])).some(
          (name) => name.startsWith(raw.id + '-') && name.endsWith('.fit16'),
        ),
      { timeout: 20000 },
    )
    .toBe(true)
  const main = page.getByTestId('main-preview')
  const select = page.getByRole('button', { name: `Select ${raw.filename}`, exact: true })
  await select.hover()
  const gate = await holdNative(app, raw.id)
  const offers = await page.evaluateHandle((id) => {
    const transfers: {
      width: number
      height: number
      generation: number
      dpr: number
      bytes: number
    }[] = []
    let adoptions = 0
    const stop = window.irodori.onInteractiveFit(
      (f) => {
        if (f.photoId === id)
          transfers.push({
            ...f.viewport,
            generation: f.target.generation,
            dpr: f.dpr,
            bytes: f.pixels.length,
          })
      },
      (f) => {
        if (f.photoId === id) adoptions++
      },
    )
    return { stop, read: () => ({ transfers, adoptions }) }
  }, raw.id)
  try {
    const first = await select.evaluate(async (button, id) => {
      const start = performance.now()
      ;(button as HTMLButtonElement).click()
      while (performance.now() - start < 3000) {
        await new Promise(requestAnimationFrame)
        const c = document.querySelector<HTMLCanvasElement>('[data-testid="edited-view"]')
        if (
          c?.dataset.photoId === id &&
          c.dataset.cache === 'fit-cache' &&
          c.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
        )
          return {
            at: performance.now() - start,
            generation: c.dataset.targetGeneration,
            serial: c.dataset.fencedAt,
          }
      }
      throw Error('The saved view did not paint')
    }, raw.id)
    const prior = await gate.evaluate((g) => g.read().length)
    if (change === 'width') await setEditorContentSize(app, page, 1260, 810)
    if (change === 'Retina')
      await page.evaluate(() => {
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 })
        window.dispatchEvent(new Event('resize'))
      })
    let transition: { before: number; after: number; stimulus: string } | undefined
    if (change === 'generation') {
      transition = await page.evaluate(async () => {
        const before = await window.irodori.getDisplayState()
        const caps = before.capabilities!
        // A forced sRGB window cannot enable P3. Headroom also changes the
        // saved view's display identity, even with SDR selected.
        const next = await window.irodori.reportDisplayCapabilities(
          caps.p3
            ? { ...caps, p3: false }
            : { ...caps, headroomStops: before.headroom === 1 ? 1 : 0 },
        )
        return {
          before: before.generation,
          after: next.generation,
          stimulus: caps.p3 ? 'gamut' : 'headroom',
        }
      })
      expect(transition.before).toBe(Number(first.generation))
      expect(transition.after).toBeGreaterThan(transition.before)
    }
    const current = await page.evaluate(
      async ({ id, revision, first, stable }) => {
        const started = performance.now()
        const view = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
        const display = await window.irodori.getDisplayState()
        let previous
        while (performance.now() - started < 6500) {
          await new Promise(requestAnimationFrame)
          const c = document.querySelector<HTMLCanvasElement>('[data-testid="edited-view"]')
          const graph = document.querySelector('[data-preview-samples]')
          const d = c?.dataset
          const enabled = Array.from(
            document.querySelectorAll<HTMLInputElement>(
              '[data-testid="adjustments-panel"] input[type=range]',
            ),
          ).some((r) => !r.disabled && r.checkVisibility({ checkVisibilityCSS: true }))
          if (
            c &&
            d &&
            d.photoId === id &&
            d.revision === revision &&
            d.targetGeneration === String(display.generation) &&
            !!d.fencedAt &&
            (first.serial === d.fencedAt) === stable &&
            c.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
            c.width === Math.round(view.clientWidth * devicePixelRatio) &&
            c.height === Math.round(view.clientHeight * devicePixelRatio) &&
            c.getContext('webgpu')?.getConfiguration()?.colorSpace === display.colorSpace &&
            graph?.checkVisibility({ checkVisibilityCSS: true }) &&
            graph.querySelectorAll('svg[data-animating=false] path[d]').length === 3 &&
            enabled
          ) {
            if (previous === d.fencedAt)
              return {
                cache: d.cache,
                generation: d.targetGeneration,
                width: c.width,
                height: c.height,
                ms: performance.now() - started,
              }
            previous = d.fencedAt
          } else previous = undefined
        }
        return null
      },
      { id: raw.id, revision, first, stable: change === 'stable' },
    )
    const report = await offers.evaluate((o) => o.read())
    const requests = await gate.evaluate((g) => g.read().length)
    info.annotations.push({
      type: 'hit-change',
      description: JSON.stringify({
        change,
        first,
        current,
        transition,
        prior,
        requests,
        ...report,
      }),
    })
    expect(prior).toBe(0)
    expect(requests).toBe(1)
    expect(current).not.toBeNull()
    await expect(main).toBeHidden()
    if (transition) {
      expect(current?.generation).toBe(String(transition.after))
      expect(report.transfers.at(-1)?.generation).toBe(transition.after)
    }
    if (change === 'stable') {
      expect(report.adoptions).toBe(1)
      expect(report.transfers).toEqual([])
    } else {
      expect(current?.cache).toBe('interactive-fit')
      expect(report.transfers.at(-1)?.bytes).toBe(current!.width * current!.height * 8)
    }
    await gate.evaluate((g) => g.release())
    await expect(main).toHaveAttribute('data-presented-settings-revision', revision, {
      timeout: 60000,
    })
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
    expect(await page.evaluate((id) => window.irodori.getEditHistory(id), raw.id)).toEqual(saved)
  } finally {
    await gate.evaluate((g) => g.release())
    await gate.dispose()
    await offers.evaluate((o) => o.stop())
    await offers.dispose()
    if (change === 'Retina')
      await page.evaluate(() => Reflect.deleteProperty(window, 'devicePixelRatio'))
  }
}

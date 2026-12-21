import { expect, type Locator } from '@playwright/test'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import type { EditHistory } from '../src/shared/edits'
import type { DesktopSession } from './electron.fixture'
import { openInspectorTool } from './inspector.helpers'
import {
  displayedPixels,
  distribution,
  navigationObserver,
  navigationReady,
} from './masked-navigation-native.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'

// Even pixels out, odd pixels back: each delivered EV identifies just one input,
// even on reversal. Mirror the path after Undo. Never pace on preview completion.
const path = [
  ...Array.from({ length: 16 }, (_, i) => 2 * (i + 1)),
  ...Array.from({ length: 32 }, (_, i) => 31 - 2 * i),
]

interface Input {
  at: number
  ev: number
  published?: number
  fenced?: number
  observed?: number
}

function observeDrag(
  slider: Locator,
  control: Awaited<ReturnType<typeof navigationObserver>>,
  photoId: string,
  revision: number,
) {
  return slider.evaluateHandle(
    (element, { control, photoId, revision }) => {
      const range = element as HTMLInputElement
      const viewport = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
      const canvas = () =>
        viewport.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
      const initial = canvas()
      const { backend, presentedSourceIdentity, targetGeneration, maskedTextureKey } =
        initial.dataset
      const hdr = backend === 'webgpu-hdr'
      const inputs: Input[] = []
      let probe: ReturnType<typeof control.stopCounts> | undefined
      let down = 0,
        moves = 0,
        up = 0,
        history = 0,
        normal = 0
      let error = ''
      let hiddenFrames = 0
      let handoffFrames = 0
      let heldFrames = 0
      let staleTextureDraws = 0
      let ticking = 0
      const sampleTexture = () => {
        const c = canvas()
        const retained = viewport.querySelector<HTMLElement>('[data-testid="retained-preview"]')!
        const bitmap = viewport.querySelector<HTMLCanvasElement>('[data-testid="bitmap-handoff"]')
        if (bitmap && getComputedStyle(bitmap).visibility === 'visible' && bitmap.width > 0) {
          handoffFrames++
          if (bitmap === initial && viewport.dataset.resolution === 'updating') heldFrames++
        } else if ([c, retained].every((el) => getComputedStyle(el).visibility !== 'visible'))
          hiddenFrames++
        if (c.dataset.preparedMaskKey === maskedTextureKey && Number(c.dataset.exposure) !== 0)
          staleTextureDraws++
        if (!normal) ticking = requestAnimationFrame(sampleTexture)
      }
      let finish!: () => void
      const complete = new Promise<void>((resolve) => {
        finish = resolve
      })
      const fail = (cause: unknown) => {
        error = String(cause)
        finish()
      }
      const press = (event: PointerEvent) => {
        if (!event.isTrusted || event.target !== range) return
        down = performance.now()
        control.startCounts()
        if (maskedTextureKey) ticking = requestAnimationFrame(sampleTexture)
      }
      const move = (event: PointerEvent) => {
        if (down && !up && event.isTrusted && event.buttons === 1) moves++
      }
      const input = (event: Event) => {
        if (down && !up && event.isTrusted)
          inputs.push({ at: performance.now(), ev: range.valueAsNumber })
      }
      const release = (event: PointerEvent) => {
        if (!down || !event.isTrusted || event.target !== range) return
        up = performance.now()
        probe = control.stopCounts()
      }
      const lostFocus = () => fail('Foreground focus changed during the Exposure measurement')
      window.addEventListener('pointerdown', press, true)
      window.addEventListener('pointermove', move, true)
      range.addEventListener('input', input, true)
      window.addEventListener('pointerup', release, true)
      window.addEventListener('blur', lostFocus)
      const unsubscribe = window.irodori.onLibraryEvent(({ editsChanged }) => {
        if (editsChanged?.photoId === photoId && editsChanged.revision === revision) {
          history = performance.now()
          if (normal) finish()
        }
      })

      // Observe actual draws, not React drafts, requests or geometry notifications.
      // HDR publishes its completed serial after the final queue fence. WebGL
      // publishes on submission, so insert a nonblocking fence for that draw.
      const presented = async () => {
        const c = canvas()
        const d = c.dataset
        const serial = d.presentationSerial
        const active = !up
        const ev = Number(d.exposure)
        const sample = active ? inputs.find((i) => i.ev === ev) : inputs.at(-1)
        if (!sample || sample.ev !== ev || !serial || d.backend !== backend) return
        if (active) {
          if (c !== initial || sample.observed || d.gesturing !== 'true') return
          sample.published ??= performance.now()
        }
        const matches = () =>
          c.isConnected &&
          d.presentationSerial === serial &&
          d.editing === 'ready' &&
          d.comparison === 'after' &&
          viewport.dataset.mode === 'fit' &&
          !document.hidden &&
          c.style.visibility !== 'hidden' &&
          (!hdr ||
            (d.completedEditSerial &&
              d.presentedSourceIdentity === d.requestedSourceIdentity &&
              (!active || d.presentedSourceIdentity === presentedSourceIdentity) &&
              d.targetGeneration === targetGeneration)) &&
          (!maskedTextureKey ||
            (d.preparedMaskState === 'ready' &&
              !!d.maskedTextureKey &&
              d.preparedMaskKey === d.maskedTextureKey &&
              d.maskedTextureKey !== maskedTextureKey))
        const confirmed = () =>
          d.gesturing === 'false' &&
          (hdr
            ? d.presentedSettingsRevision === String(revision) &&
              d.requestedSerial === d.completedEditSerial &&
              d.requestedEpoch === d.presentedEpoch &&
              d.quality === 'normal' &&
              d.presentedPolicy === 'reference'
            : d.frameGeometryRevision === String(revision))
        if (!active && !confirmed()) return
        if (!hdr) await control.fence(c)
        if (active && !up) sample.fenced ??= performance.now()
        // A superseded serial is not evidence that the photographer saw that EV.
        // This is a following-frame observation, not physical display scanout.
        requestAnimationFrame(() => {
          if (!matches()) return
          if (active) {
            if (!up) sample.observed ??= performance.now()
          } else if (!normal && confirmed()) {
            normal = performance.now()
            if (history) finish()
          }
        })
      }
      const observer = new MutationObserver((changes) => {
        if (normal || !changes.some((change) => change.target === canvas())) return
        void presented().catch(fail)
      })
      // Preparing Texture can replace the canvas on release.
      observer.observe(viewport, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-presentation-serial'],
      })
      return {
        // Wait inside the renderer. Don't poll history, capture pixels or
        // transfer samples through Playwright while measuring the release.
        read: async () => {
          if (!up || !inputs.length) throw new Error('Missing trusted Exposure drag or release')
          const timer = setTimeout(() => {
            fail(`Exposure revision ${revision} timed out: history=${history}, normal=${normal}`)
          }, 60000)
          await complete
          clearTimeout(timer)
          if (error) throw new Error(error)
          return {
            inputs,
            down,
            moves,
            up,
            history,
            normal,
            probe,
            hiddenFrames,
            staleTextureDraws,
            handoffFrames,
            heldFrames,
          }
        },
        close: () => {
          cancelAnimationFrame(ticking)
          observer.disconnect()
          unsubscribe()
          window.removeEventListener('pointerdown', press, true)
          window.removeEventListener('pointermove', move, true)
          range.removeEventListener('input', input, true)
          window.removeEventListener('pointerup', release, true)
          window.removeEventListener('blur', lostFocus)
        },
      }
    },
    { control, photoId, revision },
  )
}

async function drag(
  { app, page }: DesktopSession,
  photoId: string,
  revision: number,
  direction: number,
) {
  const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
  await expect(slider).toBeEnabled()
  await expect(slider).toHaveValue('0')
  await slider.scrollIntoViewIfNeeded()
  await focusPreviewWindow(app, page)
  const box = await slider.boundingBox()
  if (!box || box.width < 80) throw new Error('Exposure track is not available')
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  await page.mouse.move(x, y)
  const control = await navigationObserver(page)
  try {
    await control.evaluate((o) => o.settle('fit'))
    const trace = await observeDrag(slider, control, photoId, revision)
    try {
      await page.mouse.down()
      try {
        // Schedule at 60 Hz without waiting for a render. If Chromium
        // backpressures pointer events, report the actual delivered cadence.
        const start = performance.now()
        for (const [i, offset] of path.entries()) {
          const delay = start + i * (1000 / 60) - performance.now()
          if (delay > 0) await wait(delay)
          await page.mouse.move(x + direction * offset, y)
        }
      } finally {
        await page.mouse.up()
      }
      const result = await trace.evaluate((o) => o.read())
      const { inputs, down, up } = result
      expect(up).toBeGreaterThan(down)
      expect(inputs.some((i) => i.ev * direction > 0)).toBe(true)
      expect(inputs.at(-1)!.ev * direction).toBeLessThan(0)
      expect(new Set(inputs.map((i) => i.ev)).size, 'Unambiguous Exposure values').toBe(
        inputs.length,
      )
      await navigationReady(page, photoId, revision)
      await expect(page.getByTestId('main-preview')).toHaveAttribute(
        'data-exposure',
        String(inputs.at(-1)!.ev),
      )
      return result
    } finally {
      await trace.evaluate((o) => o.close())
      await trace.dispose()
    }
  } finally {
    await control.evaluate((o) => o.close())
    await control.dispose()
  }
}

const ms = (value: number) => Math.round(value * 10) / 10
const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i])
const stats = (times: number[]) => (times.length ? distribution(times.map(ms)) : null)

export async function measureMaskedExposure(
  session: DesktopSession,
  initial: EditHistory,
  texture: boolean,
) {
  const { page } = session
  const { photoId, settings, cursor } = initial
  const canvas = page.getByTestId('main-preview')
  await openInspectorTool(page, 'Light')
  await expect(canvas).toHaveAttribute('data-exposure', '0')
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  const geometry = await canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement
    const v = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
    return {
      backend: c.dataset.backend,
      dpr: devicePixelRatio,
      content: [innerWidth, innerHeight],
      backing: [c.width, c.height],
      image: [v.dataset.imageWidth, v.dataset.imageHeight],
      policy: c.dataset.interactivePolicy,
    }
  })
  const key = await canvas.getAttribute('data-masked-texture-key')
  if (texture) expect(key).toMatch(/^[a-f0-9]{64}$/)
  else expect(key).toBeNull()
  // WebGPU swapchain textures can be cleared immediately after presentation.
  // Witness that route through the window, outside all timed intervals.
  const witness = async () => {
    if (geometry.backend === 'webgl2') return displayedPixels(canvas)
    const box = await canvas.boundingBox()
    if (!box) throw new Error('Missing Exposure canvas')
    const native = await session.app.browserWindow(page)
    const sample = await native.evaluate(
      async (win, box) =>
        (
          await win.capturePage({
            x: Math.round(box.x + box.width / 2) - 90,
            y: Math.round(box.y + box.height / 2) - 60,
            width: 180,
            height: 120,
          })
        )
          .toBitmap()
          .toString('base64'),
      box,
    )
    return createHash('sha256').update(sample).digest('hex')
  }
  const pixels = await witness()
  const readHistory = () => page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
  const drags = []
  const inputGaps: number[] = [],
    updateGaps: number[] = [],
    latency: number[] = [],
    gpu: number[] = []
  let revision = initial.revision
  for (const direction of [1, -1]) {
    const {
      inputs,
      moves,
      down,
      up,
      normal,
      history,
      probe,
      hiddenFrames,
      staleTextureDraws,
      handoffFrames,
      heldFrames,
    } = await drag(session, photoId, ++revision, direction)
    const last = inputs.at(-1)!
    const saved = await readHistory()
    expect(saved.revision).toBe(revision)
    expect(saved.cursor).toBe(cursor + 1)
    expect(saved.snapshots).toHaveLength(cursor + 2)
    expect(saved.settings).toEqual({ ...settings, exposureEv: last.ev })
    expect(saved.snapshots[saved.cursor].settings).toEqual(saved.settings)
    expect(history).toBeGreaterThanOrEqual(up)
    expect(probe?.clones).toBe(0)
    expect(probe?.serializations).toBe(0)
    expect(probe?.glUploads).toBe(0)
    const settled = await witness()
    if (texture) {
      expect(hiddenFrames).toBe(0)
      expect(heldFrames).toBeGreaterThan(0)
      expect(staleTextureDraws).toBe(0)
      await expect(canvas).not.toHaveAttribute('data-masked-texture-key', key!)
    }
    expect(settled).not.toBe(pixels)

    const updates = inputs.flatMap((i) => (i.observed ? [i.observed] : [])).sort((a, b) => a - b)
    if (!texture) expect(updates.length).toBeGreaterThan(0)
    inputGaps.push(...gaps(inputs.map((i) => i.at)))
    updateGaps.push(...gaps(updates))
    for (const i of inputs) {
      if (i.observed) latency.push(i.observed - i.at)
      if (i.fenced) gpu.push(i.fenced - i.at)
    }
    drags.push({
      moves,
      inputs: inputs.length,
      coalescedOrPendingAtUp: inputs.filter((i) => !i.published).length,
      fenced: inputs.filter((i) => i.fenced).length,
      observed: updates.length,
      durationMs: ms(up - down),
      longestSilenceMs: ms(Math.max(...gaps([inputs[0].at, ...updates, up]))),
      ev: last.ev,
      revision,
      releaseToHistoryEventMs: ms(history - up),
      releaseToNormalMs: ms(normal - up),
      lastInputToNormalMs: ms(normal - last.at),
      settled,
      probe,
      hiddenFrames,
      staleTextureDraws,
      handoffFrames,
      heldFrames,
    })
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await navigationReady(page, photoId, ++revision)
    const undone = await readHistory()
    expect(undone.revision).toBe(revision)
    expect(undone.cursor).toBe(cursor)
    expect(undone.settings).toEqual(settings)
    await expect(canvas).toHaveAttribute('data-exposure', '0')
    if (texture) {
      await expect(canvas).toHaveAttribute('data-masked-texture-key', key!)
    }
    expect(await witness()).toBe(pixels)
  }
  // Never span release, Undo or a new gesture with a gap. Texture can withhold
  // all active draws until the new stack is prepared; absent samples stay null.
  return {
    ...geometry,
    drags,
    inputGapMs: stats(inputGaps),
    fenceLatencyMs: stats(gpu),
    observedLatencyMs: stats(latency),
    observedGapMs: stats(updateGaps),
  }
}

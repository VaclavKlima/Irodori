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
import { writeReading } from './masked-controls.helpers'
import { photoVisibility } from './photo-feedback.helpers'
import { directionalResponses, preparedFeedback } from './prepared-feedback.helpers'

// Even pixels out, odd pixels back: each delivered EV identifies just one input,
// even on reversal. Mirror the path after Undo. Never pace on preview completion.
const path = [
  ...Array.from({ length: 16 }, (_, i) => 2 * (i + 1)),
  ...Array.from({ length: 32 }, (_, i) => 31 - 2 * i),
]

interface Input {
  at: number
  ev: number
  imageAt?: number
  published?: number
  fenced?: number
  observed?: number
  frame?: Record<string, number>
}

async function observeDrag(
  slider: Locator,
  control: Awaited<ReturnType<typeof navigationObserver>>,
  photoId: string,
  revision: number,
  temperature: boolean,
) {
  return slider.evaluateHandle(
    (element, { control, photoId, revision, target, visibility, temperature, feedback }) => {
      const range = element as HTMLInputElement
      const viewport = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
      const canvas = () =>
        viewport.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
      const initial = canvas()
      const { backend, presentedSourceIdentity, targetGeneration, maskedTextureKey } =
        initial.dataset
      const hdr = backend === 'webgpu-hdr'
      const inputs: Input[] = []
      const queries: Record<string, unknown>[] = []
      const pending: { at: number; input: number; requested: number; completed: number }[] = []
      const timings =
        initial.dataset.gpuTimings === 'available'
          ? new MutationObserver(() => {
              if (initial.dataset.gpuFrameTimings)
                queries.push(JSON.parse(initial.dataset.gpuFrameTimings))
            })
          : undefined
      timings?.observe(initial, { attributes: true, attributeFilter: ['data-gpu-frame-timings'] })
      let probe: ReturnType<typeof control.stopCounts> | undefined
      let down = 0,
        moves = 0,
        up = 0,
        history = 0,
        normal = 0
      let error = ''
      let hiddenFrames = 0
      let blankMs = 0
      let blankStart = 0
      let loaderFrames = 0
      let staleFrames = 0
      let placeholderFrames = 0
      let handoffFrames = 0
      let heldFrames = 0
      let heldMs = 0
      let heldStart: number | undefined
      let staleTextureDraws = 0
      let gesture = ''
      let observedSerial = 0
      let firstFinal = 0
      let lastPainted = -1
      let releaseDraft: string | undefined
      let releaseSerial: string | undefined
      let ticking = 0
      const requestId = initial.dataset.previewRequestId
      const geometry = [
        initial.clientWidth,
        initial.clientHeight,
        initial.width,
        initial.height,
        devicePixelRatio,
      ].join(':')
      const sampleVisibility = () => {
        const c = canvas()
        const state = visibility.sample(viewport, photoId)
        const now = performance.now()
        const draft = viewport.querySelector<HTMLCanvasElement>('[data-fit-edit]')
        if (draft && visibility.visible(draft)) {
          const edit = JSON.parse(draft.dataset.fitEdit!)
          const graph = document.querySelector<SVGSVGElement>(
            '[data-preview-samples] svg[data-animating="false"]',
          )
          const paths =
            graph && visibility.visible(graph) ? graph.querySelectorAll('path[d]') : undefined
          feedback.sample(inputs, now, !!up, {
            serial: edit.serial,
            value: temperature ? edit.whiteBalance?.kelvin : edit.exposureEv,
            image: edit.sha256,
            graphSerial: Number(graph?.dataset.fitEditSerial),
            graph:
              paths?.length === 3 ? Array.from(paths, (p) => p.getAttribute('d')).join(';') : '',
            authorized:
              edit.photoId === photoId &&
              edit.revision === revision - 1 &&
              edit.requestId === requestId &&
              draft.dataset.targetGeneration === targetGeneration &&
              [
                draft.clientWidth,
                draft.clientHeight,
                draft.width,
                draft.height,
                devicePixelRatio,
              ].join(':') === geometry &&
              viewport.dataset.mode === 'fit' &&
              state !== 'stale',
          })
        }
        if (state === 'blank') {
          hiddenFrames++
          blankStart ||= now
        } else if (blankStart) {
          blankMs += now - blankStart
          blankStart = 0
        }
        if (state === 'stale') staleFrames++
        if (state === 'placeholder') placeholderFrames++
        const loader = viewport.querySelector('[role="status"]')
        if (loader && visibility.visible(loader) && loader.textContent?.includes('Loading preview'))
          loaderFrames++
        const bitmap = viewport.querySelector<HTMLCanvasElement>('[data-testid="bitmap-handoff"]')
        if (bitmap && visibility.visible(bitmap)) {
          handoffFrames++
          if (bitmap === initial && viewport.dataset.resolution === 'updating') heldFrames++
        }
        if (
          hdr &&
          maskedTextureKey &&
          !up &&
          c === initial &&
          state === 'main' &&
          c.dataset.preparedMaskKey === maskedTextureKey &&
          c.dataset.presentedSourceIdentity === presentedSourceIdentity &&
          c.dataset.targetGeneration === targetGeneration &&
          c.dataset.presentedSettingsRevision === String(revision - 1) &&
          viewport.dataset.resolution === 'updating'
        ) {
          heldFrames++
          heldStart ??= now
        } else if (heldStart !== undefined) {
          heldMs += (up || now) - heldStart
          heldStart = undefined
        }
        if (
          maskedTextureKey &&
          c?.dataset.preparedMaskKey === maskedTextureKey &&
          Number(c.dataset.exposure) !== 0
        )
          staleTextureDraws++
        if (!normal) ticking = requestAnimationFrame(sampleVisibility)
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
        ticking = requestAnimationFrame(sampleVisibility)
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
        releaseDraft = initial.dataset.textureDraft
        releaseSerial = initial.dataset.presentationSerial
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
      const presented = async (c: HTMLCanvasElement) => {
        const d = c.dataset
        const draft = d.textureDraft && JSON.parse(d.textureDraft)
        const serial = d.textureDraft || d.presentationSerial
        const baseSerial = d.presentationSerial
        const active = !up
        const ev = temperature
          ? JSON.parse(d.whiteBalance ?? '{}').kelvin
          : draft
            ? draft.exposure
            : Number(d.exposure)
        // Never credit the baked main canvas on a prepared RAW as an
        // interactive response, even if an old value happens to match.
        if (active && hdr && maskedTextureKey) return
        const sample = active ? inputs.find((i) => i.ev === ev) : inputs.at(-1)
        if (!sample || sample.ev !== ev || !serial || d.backend !== backend) return
        if (draft) {
          gesture ||= draft.gesture
          if (draft.serial === observedSerial) return
          if (
            !gesture ||
            draft.gesture !== gesture ||
            draft.photoId !== photoId ||
            draft.revision !== revision - 1 ||
            draft.stack !== maskedTextureKey ||
            (active && draft.epoch !== Number(d.editingEpoch)) ||
            draft.dpr !== devicePixelRatio ||
            draft.width !== c.width ||
            draft.height !== c.height ||
            !Number.isSafeInteger(draft.serial) ||
            draft.serial < observedSerial ||
            draft.target !== target ||
            !draft.recipe ||
            JSON.parse(draft.recipe).exposureEv !== ev
          ) {
            staleTextureDraws++
            return
          }
        }
        if (active) {
          if (c !== initial || sample.observed || d.gesturing !== 'true') return
          sample.published ??= performance.now()
          if (hdr && d.frameTimings) sample.frame = JSON.parse(d.frameTimings)
        }
        const matches = () =>
          c.isConnected &&
          ((d.textureDraft || d.presentationSerial) === serial ||
            (draft &&
              !d.textureDraft &&
              up &&
              c === initial &&
              releaseDraft === serial &&
              d.presentationSerial === baseSerial &&
              releaseSerial === baseSerial)) &&
          (draft || d.editing === 'ready') &&
          d.comparison === 'after' &&
          viewport.dataset.mode === 'fit' &&
          visibility.visible(c) &&
          visibility.sample(viewport, photoId) !== 'stale' &&
          (!hdr ||
            (d.completedEditSerial &&
              d.presentedSourceIdentity === d.requestedSourceIdentity &&
              (!active || d.presentedSourceIdentity === presentedSourceIdentity) &&
              d.targetGeneration === targetGeneration)) &&
          (draft ||
            !maskedTextureKey ||
            ((hdr ? d.textureDrawStage === 'presented' : d.preparedMaskState === 'ready') &&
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
        if (!active && !draft && !confirmed() && hdr && d.presentationIntent !== 'interactive')
          return
        if (!hdr) await control.fence(c)
        if (active && !up) sample.fenced ??= performance.now()
        // A superseded serial is not evidence that the photographer saw that EV.
        // This is a following-frame observation, not physical display scanout.
        requestAnimationFrame(() => {
          if (!matches()) return
          const index = inputs.indexOf(sample)
          if (index < lastPainted) {
            staleTextureDraws++
            return
          }
          lastPainted = index
          if (draft) observedSerial = draft.serial
          if (!up) sample.observed ??= performance.now()
          else if (sample === inputs.at(-1)) firstFinal ||= performance.now()
          if (!active && !draft && !normal && confirmed()) {
            normal = performance.now()
            if (history) finish()
          }
        })
      }
      const observer = new MutationObserver((changes) => {
        if (normal) return
        if (hdr && down) {
          const d = initial.dataset
          const requested = Number(d.requestedSerial)
          const completed = Number(d.completedEditSerial)
          if (requested !== pending.at(-1)?.requested || completed !== pending.at(-1)?.completed)
            pending.push({
              at: performance.now() - down,
              input: inputs.length,
              requested,
              completed,
            })
        }
        for (const target of new Set(
          changes
            .filter((c) => c.attributeName !== 'data-requested-serial')
            .map((change) => change.target),
        ))
          if (target instanceof HTMLCanvasElement && (target === initial || target === canvas()))
            void presented(target).catch(fail)
      })
      // Preparing Texture can replace the canvas on release.
      observer.observe(viewport, {
        subtree: true,
        attributes: true,
        attributeFilter: [
          'data-texture-draw-stage',
          'data-presentation-serial',
          'data-texture-draft',
          'data-requested-serial',
        ],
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
            pending,
            queries,
            down,
            moves,
            up,
            history,
            normal,
            firstFinal: inputs.at(-1)?.observed ?? feedback.read(inputs).finalDraft ?? firstFinal,
            probe,
            hiddenFrames,
            blankMs: blankMs + (blankStart ? Math.max(0, normal - blankStart) : 0),
            staleFrames,
            placeholderFrames,
            loaderFrames,
            staleTextureDraws,
            handoffFrames,
            heldFrames,
            heldMs,
            feedback: feedback.read(inputs),
          }
        },
        close: () => {
          cancelAnimationFrame(ticking)
          timings?.disconnect()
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
    {
      control,
      feedback: await slider.page().evaluateHandle(preparedFeedback),
      temperature,
      visibility: await slider.page().evaluateHandle(photoVisibility),
      photoId,
      revision,
      target: await slider.evaluate(
        async () => (await window.irodori.getDisplayState()).generation,
      ),
    },
  )
}

async function drag(
  { app, page }: DesktopSession,
  photoId: string,
  revision: number,
  direction: number,
  cadence?: 60 | 120,
  temperature = false,
) {
  const slider = page.getByRole('slider', {
    name: temperature ? 'Temperature' : 'Exposure',
    exact: true,
  })
  await expect(slider).toBeEnabled()
  if (!temperature) await expect(slider).toHaveValue('0')
  await slider.scrollIntoViewIfNeeded()
  await focusPreviewWindow(app, page)
  const box = await slider.boundingBox()
  if (!box || box.width < 80) throw new Error('Exposure track is not available')
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  // Keep the historical 48 moves unmodified. In the longer cadence
  // experiments use both halves of the track and two reversals, still
  // with a unique value for every input that the OS actually delivers.
  const radius = Math.min(32, Math.floor((box.width - 24) / 4))
  const offsets = cadence
    ? [
        ...Array.from({ length: radius }, (_, i) => (i + 1) * 2),
        ...Array.from({ length: radius * 2 }, (_, i) => (radius - i) * 2 - 1),
        ...Array.from({ length: radius }, (_, i) => (i - radius) * 2),
      ]
    : path
  await page.mouse.move(x, y)
  const control = await navigationObserver(page)
  try {
    await control.evaluate((o) => o.settle('fit'))
    const trace = await observeDrag(slider, control, photoId, revision, temperature)
    try {
      await page.mouse.down()
      try {
        // Schedule without waiting for a render. If Chromium
        // backpressures pointer events, report the actual delivered cadence.
        const start = performance.now()
        for (const [i, offset] of offsets.entries()) {
          const delay = start + i * (1000 / (cadence ?? 60)) - performance.now()
          if (delay > 0) await wait(delay)
          await page.mouse.move(x + direction * offset, y)
        }
      } finally {
        await page.mouse.up()
      }
      const result = await trace.evaluate((o) => o.read())
      await writeReading(result)
      const { inputs, down, up } = result
      expect(up).toBeGreaterThan(down)
      if (!temperature) {
        expect(inputs.some((i) => i.ev * direction > 0)).toBe(true)
        expect(inputs.at(-1)!.ev * direction).toBeLessThan(0)
        expect(new Set(inputs.map((i) => i.ev)).size, 'Unambiguous Exposure values').toBe(
          inputs.length,
        )
      }
      await navigationReady(page, photoId, revision)
      if (!temperature)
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

/** Observe handler durations on the main clock. These overlap: never add
 * them or subtract them from renderer timestamps. Do not copy the replies. */
async function observeRelease({ app }: DesktopSession) {
  return app.evaluateHandle(({ ipcMain, app }) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const originals = new Map<string, Handler>()
    const spans: { channel: string; durationMs: number }[] = []
    for (const channel of ['edits:update', 'edits:get', 'preview:hdr', 'masks:coverage']) {
      const original = handlers.get(channel)!
      originals.set(channel, original)
      handlers.set(channel, async (...args) => {
        const start = performance.now()
        try {
          return await original(...args)
        } finally {
          spans.push({ channel, durationMs: performance.now() - start })
        }
      })
    }
    let peakKiB = 0
    const sample = setInterval(() => {
      peakKiB = Math.max(
        peakKiB,
        app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
      )
    }, 100)
    return () => {
      clearInterval(sample)
      for (const [channel, original] of originals) handlers.set(channel, original)
      return { spans, peakKiB }
    }
  })
}

export async function measureMaskedExposure(
  session: DesktopSession,
  initial: EditHistory,
  texture: boolean | 'prepared',
  cadence?: 60 | 120,
  temperature = false,
) {
  const { page } = session
  const { photoId, settings, cursor } = initial
  const canvas = page.getByTestId('main-preview')
  await openInspectorTool(page, temperature ? 'Color' : 'Light')
  // History records settings, not the camera calibration used for As Shot.
  const tint = temperature
    ? settings.whiteBalance.mode === 'custom'
      ? settings.whiteBalance.tint
      : await page.evaluate(
          async (id) => (await window.irodori.getEdits(id)).whiteBalanceProfile!.estimate.tint,
          photoId,
        )
    : undefined
  await expect(canvas).toHaveAttribute('data-exposure', '0')
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  const geometry = await canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement
    const v = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
    const gl = c.dataset.backend === 'webgl2' ? c.getContext('webgl2') : null
    const debug = gl?.getExtension('WEBGL_debug_renderer_info')
    const adapter =
      gl && debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : c.getContext('webgpu')?.getConfiguration()?.device.adapterInfo
    return {
      adapter:
        typeof adapter === 'string'
          ? adapter
          : adapter && [adapter.vendor, adapter.architecture, adapter.description, adapter.device],
      backend: c.dataset.backend,
      sourceCache: c.dataset.sourceCache,
      ramBytes: Number(c.dataset.allocatedRamBytes),
      gpuBytes: Number(c.dataset.allocatedGpuBytes),
      ramBudgetBytes: Number(c.dataset.ramBudgetBytes),
      gpuBudgetBytes: Number(c.dataset.vramBudgetBytes),
      dpr: devicePixelRatio,
      content: [innerWidth, innerHeight],
      backing: [c.width, c.height],
      image: [v.dataset.imageWidth, v.dataset.imageHeight],
      policy: c.dataset.interactivePolicy,
      timestamps: c.dataset.gpuTimings,
      load: c.dataset.loadTimings && JSON.parse(c.dataset.loadTimings),
      tileBatch: c.dataset.tileBatch,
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
  // The working frame can establish geometry before the generated atlas
  // has decoded. Compare Undo only to a fenced draw with the masks active.
  const warmWitness = async () => {
    if (geometry.backend === 'webgl2' && settings.maskStack.length) {
      await expect(canvas).toHaveAttribute('data-local-masks-loading', 'false')
      await expect(canvas).toHaveAttribute('data-color-program', 'ready')
      await expect(canvas).toHaveAttribute('data-histogram-samples', '65536')
      const observer = await navigationObserver(page)
      try {
        await observer.evaluate((o) => o.settle('fit'))
      } finally {
        await observer.evaluate((o) => o.close())
        await observer.dispose()
      }
    }
    return witness()
  }
  const pixels = await warmWitness()
  const readHistory = () => page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
  const drags = []
  const inputGaps: number[] = [],
    updateGaps: number[] = [],
    latency: number[] = [],
    gpu: number[] = []
  let revision = initial.revision
  for (const direction of [1, -1]) {
    const spans = await observeRelease(session)
    let result, release
    try {
      result = await drag(session, photoId, ++revision, direction, cadence, temperature)
    } finally {
      release = await spans.evaluate((read) => read())
      await spans.dispose()
    }
    const {
      inputs,
      moves,
      down,
      up,
      normal,
      history,
      probe,
      hiddenFrames,
      blankMs,
      staleFrames,
      placeholderFrames,
      loaderFrames,
      staleTextureDraws,
      handoffFrames,
      heldFrames,
    } = result
    const last = inputs.at(-1)!
    const saved = await readHistory()
    expect(saved.revision).toBe(revision)
    expect(saved.cursor).toBe(cursor + 1)
    expect(saved.snapshots).toHaveLength(cursor + 2)
    if (temperature) {
      expect(saved.settings).toEqual({
        ...settings,
        whiteBalance: {
          mode: 'custom',
          kelvin: last.ev,
          tint,
        },
      })
    } else expect(saved.settings).toEqual({ ...settings, exposureEv: last.ev })
    expect(saved.snapshots[saved.cursor].settings).toEqual(saved.settings)
    expect(history).toBeGreaterThanOrEqual(up)
    expect(probe?.clones).toBe(0)
    expect(probe?.serializations).toBe(0)
    expect(probe?.glUploads).toBe(0)
    const settled = await witness()
    if (texture) {
      if (texture === true) {
        expect(hiddenFrames).toBe(0)
        expect(heldFrames).toBeGreaterThan(0)
      } else {
        const segments = directionalResponses(inputs, up)
        expect.soft(segments.length).toBeGreaterThanOrEqual(3)
        expect
          .soft(
            segments.every((s) => s.count > 0),
            JSON.stringify(segments),
          )
          .toBe(true)
        expect.soft(result.feedback.stale).toBe(0)
      }
      expect(staleTextureDraws).toBe(0)
      await expect(canvas).not.toHaveAttribute('data-texture-draft', /.+/)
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
    const reverse = cadence
      ? inputs.findIndex((sample, i) => i > 0 && (sample.ev - inputs[i - 1].ev) * direction < 0)
      : 16
    const reversed =
      reverse >= 0 ? inputs.slice(reverse).find((i) => i.observed)?.observed : undefined
    const firstImage = inputs.find((i) => i.imageAt !== undefined && i.imageAt < up)?.imageAt
    drags.push({
      control: temperature ? 'temperature' : 'exposure',
      segments: directionalResponses(inputs, up),
      feedback: result.feedback,
      heldMs: ms(result.heldMs),
      firstImageMs: firstImage === undefined ? null : ms(firstImage - inputs[0].at),
      firstResponseMs: updates.length ? ms(updates[0] - inputs[0].at) : null,
      imageToGraphMs: stats(
        inputs.flatMap((i) => (i.observed && i.imageAt ? [i.observed - i.imageAt] : [])),
      ),
      releaseToFinalDraftMs:
        result.feedback.finalDraft === undefined
          ? null
          : ms(Math.max(0, result.feedback.finalDraft - up)),
      deliveredHz: ms(((inputs.length - 1) * 1000) / (last.at - inputs[0].at)),
      release,
      moves,
      inputs: inputs.length,
      coalescedOrPendingAtUp: inputs.filter((i) => !i.published && !i.observed).length,
      fenced: inputs.filter((i) => i.fenced).length,
      observed: updates.length,
      updatesPerSecond: ms((1000 * updates.length) / (up - down)),
      lastInputToPreviewMs: result.firstFinal ? ms(result.firstFinal - last.at) : null,
      durationMs: ms(up - down),
      longestSilenceMs: ms(Math.max(...gaps([down, ...updates, up]))),
      latencyMs: stats(inputs.flatMap((i) => (i.observed ? [i.observed - i.at] : []))),
      frames: inputs.flatMap((i) => (i.frame ? [i.frame] : [])),
      pending: result.pending,
      matchedIds: inputs.flatMap((i, n) => (i.observed ? [n + 1] : [])),
      unmatched: inputs.length - updates.length,
      queries: result.queries,
      reversalMs: reversed ? ms(reversed - inputs[reverse].at) : null,
      ...(cadence && {
        trace: inputs.map((i) => [
          i.ev,
          ms(i.at - down),
          i.observed ? ms(i.observed - down) : null,
        ]),
      }),
      ev: last.ev,
      revision,
      releaseToHistoryEventMs: ms(history - up),
      releaseToNormalMs: ms(normal - up),
      lastInputToNormalMs: ms(normal - last.at),
      settled,
      probe,
      hiddenFrames,
      blankMs,
      staleFrames,
      placeholderFrames,
      loaderFrames,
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
    expect(await warmWitness()).toBe(pixels)
  }
  // Never span release, Undo or a new gesture with a gap. Texture can withhold
  // all active draws until the new stack is prepared; absent samples stay null.
  return {
    ...geometry,
    original: pixels,
    drags,
    inputGapMs: stats(inputGaps),
    fenceLatencyMs: stats(gpu),
    observedLatencyMs: stats(latency),
    observedGapMs: stats(updateGaps),
  }
}

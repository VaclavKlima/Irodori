import { expect, test, type Locator } from '@playwright/test'
import { setTimeout as wait } from 'node:timers/promises'
import type { DesktopSession } from './electron.fixture'
import {
  displayedPixels,
  navigationObserver,
  navigationReady,
} from './masked-navigation-native.helpers'
import {
  feedbackMetrics,
  feedbackTimeline,
  matchesPaint,
  observeRecipes,
  photoVisibility,
  workingSet,
  type PhotoPaint,
} from './photo-feedback.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { MASK_DESCRIPTOR_VEC4S, MASK_GPU_TEXTURE_WIDTH } from '../src/shared/masks-gpu'

export function writeReading(value: unknown) {
  return test
    .info()
    .attach('photo-feedback', { body: JSON.stringify(value), contentType: 'application/json' })
}

// Keep collecting the remaining cases after a miss. Never infer a live
// response from an eventual full-quality image.
function requireLive(metrics: ReturnType<typeof feedbackMetrics>) {
  expect.soft(metrics.responses).toBeGreaterThan(0)
  expect.soft(metrics.lastInputToPreviewMs).not.toBeNull()
  expect.soft(metrics.lastInputToNormalMs).not.toBeNull()
  if (metrics.lastInputToPreviewMs !== null && metrics.lastInputToNormalMs !== null)
    expect.soft(metrics.lastInputToPreviewMs).toBeLessThan(metrics.lastInputToNormalMs)
}

/** Match the selected root's actual GL parameters, not the slider label. The
 * first vec4 of each descriptor is geometry. Track full and partial uploads. */
export async function measureLocalControl(
  session: DesktopSession,
  photoId: string,
  id: string,
  name: 'Exposure' | 'Saturation' | 'Texture',
  reverse = false,
) {
  const { page, app } = session
  const read = () => page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
  const before = await read()
  const ordinal = before.settings.maskStack.filter((m) => m.enabled).findIndex((m) => m.id === id)
  expect(ordinal).toBeGreaterThanOrEqual(0)
  const slider = page.getByRole('slider', { name: `Local ${name}`, exact: true })
  await slider.scrollIntoViewIfNeeded()
  await focusPreviewWindow(app, page)
  const box = (await slider.boundingBox())!
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  await page.mouse.move(x, y)
  const control = await navigationObserver(page)
  await control.evaluate((o) => o.settle('fit'))
  const timeline = await page.evaluateHandle(feedbackTimeline)
  const memory = await workingSet(session)
  const target = await page.evaluate(
    async () => (await window.irodori.getDisplayState()).generation,
  )
  const recipes = await observeRecipes(session, name, id)
  const visibility = await page.evaluateHandle(photoVisibility)
  const trace = await slider.evaluateHandle(
    (el, { control, index, stride, name, revision, timeline, target, photoId, id, visibility }) => {
      const range = el as HTMLInputElement
      const main = () => document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
      const initial = main()
      const gl = initial.getContext('webgl2')!
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      const adapter = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      const { src, maskedTextureKey: stack } = initial.dataset
      let serial = 0,
        draftSerial = 0,
        gesture = '',
        tick = 0
      const { visible } = visibility
      let replacement: PhotoPaint | undefined
      const sampleVisibility = () => {
        if (
          !Array.from(
            document.querySelectorAll(
              '[data-testid="main-preview"],[data-testid="bitmap-handoff"],[data-testid="retained-preview"],[data-testid="edited-view"]',
            ),
          ).some(visible)
        )
          timeline.blank()
        if (!normal) tick = requestAnimationFrame(sampleVisibility)
      }
      const proto = WebGL2RenderingContext.prototype
      const upload = proto.texImage2D
      const sub = proto.texSubImage2D
      let packet = NaN
      let down = 0,
        up = 0,
        normal = 0
      let bytes = 0,
        writes = 0,
        bitmapBytes = 0,
        bitmapWrites = 0
      const readDiagnostics = () =>
        performance.getEntriesByType('mark').filter((e) => e.name.startsWith('mask-probe:'))
      // The additional call counters exist only on a diagnostic build. No
      // marks in an ordinary run means unavailable, not zero function calls.
      // Remember the diagnostic build independently of the per-gesture
      // counters: the previous control may have drained all its marks.
      if (readDiagnostics().length && !performance.getEntriesByName('mask-instrumented').length)
        performance.mark('mask-instrumented')
      const instrumented = performance.getEntriesByName('mask-instrumented').length > 0
      const counts = () => {
        const marks = readDiagnostics()
        const diagnostic = Object.fromEntries(
          ['pack', 'atlas', 'base'].map((name) => [
            name,
            marks.filter((m) => m.name === `mask-probe:${name}`).length,
          ]),
        )
        for (const m of marks) performance.clearMarks(m.name)
        return {
          ...control.stopCounts(),
          writes,
          uploadBytes: bytes,
          bitmapBytes,
          bitmapWrites,
          ...(instrumented && diagnostic),
        }
      }
      let active: ReturnType<typeof counts> | undefined
      function record(context: WebGL2RenderingContext, args: unknown[], partial: boolean) {
        if (down && !normal && partial && args[6] instanceof ImageBitmap) {
          bitmapBytes += args[6].width * args[6].height * 4
          bitmapWrites++
        }
        const data = args[8]
        if (!down || normal || !ArrayBuffer.isView(data)) return
        const offset = Number(args[9] ?? 0)
        const size = data instanceof Float32Array || data instanceof Uint32Array ? 4 : 1
        const channels = args[6] === context.RED_INTEGER ? 1 : 4
        const length = Math.min(
          data.byteLength / size - offset,
          Number(args[partial ? 4 : 3]) * Number(args[partial ? 5 : 4]) * channels,
        )
        bytes += size * length
        writes++
        if (
          context.canvas !== initial ||
          !(data instanceof Float32Array) ||
          context.getParameter(context.ACTIVE_TEXTURE) !== context.TEXTURE2
        )
          return
        const start = partial ? 4 * (Number(args[2]) + Number(args[3]) * stride) : 0
        if (index >= start && index < start + length) {
          packet = data[offset + index - start]
          packetInput = timeline.finish().inputs.at(-1)?.id
        }
      }
      proto.texImage2D = function (...args: unknown[]) {
        record(this, args, false)
        return Reflect.apply(upload, this, args)
      }
      proto.texSubImage2D = function (...args: unknown[]) {
        record(this, args, true)
        return Reflect.apply(sub, this, args)
      }
      let packetInput: number | undefined
      const press = (e: Event) => {
        if (!e.isTrusted) return
        down = performance.now()
        timeline.press(down)
        tick = requestAnimationFrame(sampleVisibility)
        for (const m of readDiagnostics()) performance.clearMarks(m.name)
        control.startCounts()
      }
      const input = (e: Event) => {
        if (down && !up && e.isTrusted)
          timeline.input(performance.now(), Math.fround(range.valueAsNumber))
      }
      const move = (e: PointerEvent) => {
        if (down && !up && e.isTrusted && e.buttons === 1) timeline.move()
      }
      const release = (e: Event) => {
        if (!e.isTrusted || !down) return
        up = performance.now()
        timeline.release(up)
        active = counts()
        bytes = writes = bitmapBytes = bitmapWrites = 0
        control.startCounts()
      }
      range.addEventListener('pointerdown', press, true)
      range.addEventListener('input', input, true)
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', release, true)
      const painted = async (c: HTMLCanvasElement) => {
        const d = c.dataset
        const receipt = d.textureDraft
        const draft = receipt && JSON.parse(receipt)
        const confirmed = () =>
          !d.textureDraft &&
          !!up &&
          d.frameGeometryRevision === String(revision) &&
          d.gesturing === 'false' &&
          d.editing === 'ready' &&
          (!stack ||
            (d.maskedTextureKey !== stack &&
              d.preparedMaskState === 'ready' &&
              d.maskedTextureKey === d.preparedMaskKey))
        if (d.backend !== 'webgl2' || !d.presentationSerial || (!draft && d.editing !== 'ready'))
          return
        const normalDraw = confirmed()
        const stamp = receipt ?? d.presentationSerial
        const local = draft?.local
        if (draft) {
          gesture ||= draft.gesture
          if (
            !gesture ||
            draft.gesture !== gesture ||
            draft.photoId !== photoId ||
            draft.revision !== revision - 1 ||
            draft.stack !== stack ||
            draft.target !== target ||
            draft.width !== c.width ||
            draft.height !== c.height ||
            draft.dpr !== devicePixelRatio ||
            !draft.recipe ||
            !Number.isSafeInteger(draft.serial) ||
            draft.serial < draftSerial ||
            !local ||
            local.id !== id
          ) {
            timeline.reject()
            return
          }
        }
        const replacing = !draft && normalDraw && (!!stack || c !== initial)
        const value = draft ? Math.fround(local[name]) : packet
        // A point upload by itself cannot witness an ordered spatial result.
        if (
          value === undefined ||
          (!draft && !normalDraw && (stack || c !== initial || src !== d.src))
        )
          return
        const input = timeline.submitted(stamp, value, draft ? undefined : packetInput)
        if (!replacing && input < 0) return
        const draw = ++serial
        await control.fence(c)
        await new Promise(requestAnimationFrame)
        if (
          !visible(c) ||
          (d.textureDraft ?? d.presentationSerial) !== stamp ||
          d.comparison !== 'after'
        )
          return
        if (draft) draftSerial = draft.serial
        if (replacing && confirmed()) {
          const at = performance.now()
          const display = await window.irodori.getDisplayState()
          if (normal || d.presentationSerial !== stamp || !confirmed() || !visible(c)) return
          replacement = {
            at,
            request: d.previewRequestId,
            url: d.src,
            source: d.src,
            stack: d.preparedMaskKey,
            revision: Number(d.frameGeometryRevision),
            serial: Number(stamp),
            target: display.generation,
          }
          normal = at
          return
        }
        timeline.paint(input, draw, performance.now(), normalDraw && confirmed())
        normal = timeline.finish().normal
      }
      const observer = new MutationObserver((records) => {
        if (!down || normal) return
        for (const target of new Set(records.map((r) => r.target)))
          if (target instanceof HTMLCanvasElement && (target === initial || target === main()))
            void painted(target)
      })
      observer.observe(document.querySelector('[data-testid="preview-viewport"]')!, {
        subtree: true,
        attributes: true,
        attributeFilter: [
          'data-presentation-serial',
          'data-frame-geometry-revision',
          'data-editing',
          'data-texture-draft',
          'data-gesturing',
        ],
      })
      return {
        read: async () => {
          // A 24 MP proof can take longer than five seconds. navigationReady
          // may return before its last independent fence + paint observation.
          // Wait for that observation, never synthesize its timestamp.
          while (!normal && performance.now() - up < 60000) await new Promise(requestAnimationFrame)
          return { result: timeline.finish(), active, refine: counts(), adapter, replacement }
        },
        close: () => {
          observer.disconnect()
          cancelAnimationFrame(tick)
          proto.texImage2D = upload
          proto.texSubImage2D = sub
          range.removeEventListener('pointerdown', press, true)
          range.removeEventListener('input', input, true)
          window.removeEventListener('pointermove', move, true)
          window.removeEventListener('pointerup', release, true)
        },
      }
    },
    {
      control,
      visibility,
      timeline,
      target,
      photoId,
      id,
      name,
      index: (6 + ordinal * MASK_DESCRIPTOR_VEC4S) * 4 + (name === 'Exposure' ? 4 : 10),
      stride: MASK_GPU_TEXTURE_WIDTH,
      revision: before.revision + 1,
    },
  )
  try {
    await sweep(session, x, y, reverse)
    await navigationReady(page, photoId, before.revision + 1)
    const { result, replacement, ...counts } = await trace.evaluate((t) => t.read())
    const receipts = await recipes.evaluate((r) => r.read())
    if (
      replacement &&
      receipts.some((r) =>
        matchesPaint(replacement, r, {
          photoId,
          revision: before.revision + 1,
          control: name,
          value: result.inputs.at(-1)?.value,
          target,
        }),
      )
    ) {
      result.normal = replacement.at
      result.firstFinal ||= replacement.at
    }
    const { inputs, up, normal } = result
    const peakKiB = await memory.evaluate((stop) => stop())
    const settled = await displayedPixels(page.getByTestId('main-preview'))
    const metrics = {
      ...counts,
      name,
      ...feedbackMetrics(result),
      peakKiB,
      settled,
      replacement,
      receipts,
      preparation: (await page.evaluate(() => window.irodori.getPreviewDiagnostics()))?.timings,
    }
    await writeReading(metrics)
    if (before.settings.maskStack.some((m) => m.enabled && m.texture)) requireLive(metrics)
    expect(inputs.length).toBeGreaterThan(0)
    expect(normal).toBeGreaterThan(up)
    const after = await read()
    expect(after.cursor).toBe(before.cursor + 1)
    expect(after.revision).toBe(before.revision + 1)
    const root = after.settings.maskStack.find((m) => m.id === id)!
    const saved =
      name === 'Texture'
        ? root.texture
        : name === 'Exposure'
          ? root.light.exposureEv
          : root.color.saturation
    expect(Math.fround(saved!)).toBe(inputs.at(-1)!.value)
    expect(result.stale).toBe(0)
    return metrics
  } finally {
    await recipes.evaluate((r) => r.close())
    await recipes.dispose()
    await visibility.dispose()
    await memory.evaluate((stop) => stop())
    await memory.dispose()
    await trace.evaluate((t) => t.close())
    await timeline.dispose()
    await control.evaluate((o) => o.close())
    await trace.dispose()
    await control.dispose()
  }
}

async function sweep({ page }: DesktopSession, x: number, y: number, reverse = false) {
  await page.mouse.down()
  try {
    const start = performance.now()
    for (let i = 0; i < 24; i++) {
      const delay = start + (i * 1000) / 60 - performance.now()
      if (delay > 0) await wait(delay)
      await page.mouse.move(x + (reverse && i >= 12 ? 23 - (i - 12) * 4 : (i + 1) * 2), y)
    }
  } finally {
    await page.mouse.up()
  }
}

/** Observe Photo, never the map, focus outline or moving slider label. */
export async function measureDepthControl(
  session: DesktopSession,
  slider: Locator,
  focus: boolean,
  photoId: string,
) {
  const { page, app } = session
  await slider.scrollIntoViewIfNeeded()
  await focusPreviewWindow(app, page)
  const box = (await slider.boundingBox())!
  const x = box.x + box.width / 2
  const y = focus
    ? (await page.getByTestId('depth-focus-bar').boundingBox())!.y - 4
    : box.y + box.height / 2
  await page.mouse.move(x, y)
  const main = page.getByTestId('main-preview')
  const id = await main.getAttribute('data-preview-request-id')
  const revision = Number(await main.getAttribute('data-presented-settings-revision'))
  const generation = Number(await main.getAttribute('data-target-generation'))
  const name = focus ? 'focus' : 'radius'
  const recipes = await observeRecipes(session, name)
  const visibility = await page.evaluateHandle(photoVisibility)
  const timeline = await page.evaluateHandle(feedbackTimeline)
  const memory = await workingSet(session)
  const trace = await slider.evaluateHandle(
    (el, { id, timeline, focus, photoId, visibility }) => {
      const main = () => document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
      const viewport = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
      const initial = main().dataset
      const source = initial.presentedSourceIdentity,
        target = initial.targetGeneration
      const bounds = document
        .querySelector<HTMLElement>('[data-testid="depth-focus-bar"]')!
        .getBoundingClientRect()
      const start = Number(el.getAttribute('aria-valuenow'))
      let down = 0,
        up = 0,
        origin = 0,
        draw = 0,
        latest = 0,
        frame = 0,
        last = '',
        gesture = ''
      const press = (e: PointerEvent) => {
        if (e.isTrusted) {
          origin = e.clientX
          down = performance.now()
          timeline.press(down)
        }
      }
      const move = (e: PointerEvent) => {
        if (e.isTrusted && down && !up && e.buttons) {
          timeline.move()
          if (focus)
            timeline.input(
              performance.now(),
              start + Math.round(((e.clientX - origin) * 100) / bounds.width),
            )
        }
      }
      const input = (e: Event) => {
        if (!focus && e.isTrusted)
          timeline.input(performance.now(), (el as HTMLInputElement).valueAsNumber)
      }
      const release = (e: PointerEvent) => {
        if (e.isTrusted) {
          up = performance.now()
          timeline.release(up)
        }
      }
      el.addEventListener('input', input, true)
      window.addEventListener('pointerdown', press, true)
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', release, true)
      const { visible } = visibility
      let replacement: PhotoPaint | undefined
      // The hook publishes this receipt synchronously with queue.submit.
      // Bind the input before sampling the completed draw on a later RAF.
      const submissions = new MutationObserver((records) => {
        for (const { target } of records) {
          if (!(target instanceof HTMLCanvasElement)) continue
          const stamp = target.dataset.depthDraft
          if (!stamp) continue
          const recipe = JSON.parse(JSON.parse(stamp).recipe)
          timeline.submitted(stamp, focus ? recipe.far : recipe.background)
        }
      })
      submissions.observe(viewport, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-depth-draft'],
      })
      const observe = async (c: HTMLCanvasElement) => {
        const d = c.dataset
        const stamp = d.depthDraft
        const draft = stamp && JSON.parse(stamp)
        const canonical = () =>
          !!up &&
          !draft &&
          d.previewRequestId &&
          d.previewRequestId !== id &&
          d.presentedSourceIdentity !== source &&
          d.completedEditSerial &&
          d.requestedSerial === d.completedEditSerial &&
          d.presentedSourceIdentity === d.requestedSourceIdentity &&
          d.targetGeneration === target &&
          d.quality === 'normal' &&
          d.presentedPolicy === 'reference' &&
          document.querySelector<HTMLElement>('[data-testid="depth-surface"]')?.dataset.ready ===
            'true'
        if (!draft && !canonical()) return
        if (draft) {
          gesture ||= draft.gesture
          if (
            !gesture ||
            draft.gesture !== gesture ||
            draft.source !== source ||
            draft.photoId !== photoId ||
            String(draft.target) !== target ||
            !draft.recipe ||
            !Number.isSafeInteger(draft.serial) ||
            draft.serial < latest
          ) {
            timeline.reject()
            return
          }
        }
        const recipe = draft && JSON.parse(draft.recipe)
        const index = stamp ? timeline.submitted(stamp, focus ? recipe.far : recipe.background) : -1
        const serial = stamp ?? d.presentationSerial
        if ((draft && index < 0) || !serial || serial === last) return
        last = serial
        const order = ++draw
        const gpu = c.getContext('webgpu')?.getConfiguration()?.device
        if (!gpu) return
        await gpu.queue.onSubmittedWorkDone()
        await new Promise(requestAnimationFrame)
        if (!visible(c) || serial !== (d.depthDraft ?? d.presentationSerial)) return
        if (draft) {
          latest = draft.serial
          timeline.paint(index, order, performance.now())
        } else if (canonical() && !replacement) {
          replacement = {
            at: performance.now(),
            request: d.previewRequestId,
            url: d.src,
            source: d.presentedSourceIdentity,
            stack: d.maskedTextureKey,
            revision: Number(d.presentedSettingsRevision),
            serial: Number(d.completedEditSerial),
            target: Number(d.targetGeneration),
          }
        }
      }
      const sample = () => {
        if (down && !replacement) {
          const draft = viewport.querySelector<HTMLCanvasElement>('canvas[data-depth-draft]')
          const c = draft && visible(draft) ? draft : main()
          if (c && visible(c)) void observe(c)
          else if (
            !Array.from(
              viewport.querySelectorAll(
                '[data-testid="retained-preview"],[data-testid="edited-view"]',
              ),
            ).some(visible)
          )
            timeline.blank()
        }
        if (!replacement && (!down || performance.now() - down < 60000))
          frame = requestAnimationFrame(sample)
      }
      frame = requestAnimationFrame(sample)
      return async () => {
        while (!replacement && performance.now() - down < 60000)
          await new Promise(requestAnimationFrame)
        cancelAnimationFrame(frame)
        submissions.disconnect()
        el.removeEventListener('input', input, true)
        window.removeEventListener('pointerdown', press, true)
        window.removeEventListener('pointermove', move, true)
        window.removeEventListener('pointerup', release, true)
        return { result: timeline.finish(), replacement }
      }
    },
    { id, timeline, focus, photoId, visibility },
  )
  await sweep(session, x, y, true)
  const { result, replacement } = await trace.evaluate((read) => read())
  const receipts = await recipes.evaluate((r) => r.read())
  await recipes.evaluate((r) => r.close())
  await recipes.dispose()
  await visibility.dispose()
  if (
    replacement &&
    receipts.some((r) =>
      matchesPaint(replacement, r, {
        photoId,
        revision,
        target: generation,
        control: name,
        value: result.inputs.at(-1)?.value,
      }),
    )
  ) {
    result.normal = replacement.at
    result.firstFinal ||= replacement.at
  }
  const peakKiB = await memory.evaluate((stop) => stop())
  await memory.dispose()
  await trace.dispose()
  await timeline.dispose()
  const metrics = { control: name, peakKiB, ...feedbackMetrics(result), replacement, receipts }
  await writeReading(metrics)
  requireLive(metrics)
  await expect(main).not.toHaveAttribute('data-preview-request-id', id!, { timeout: 30000 })
  expect(result.stale).toBe(0)
  expect(result.moves).toBeGreaterThan(0)
  expect(result.normal).toBeGreaterThan(result.up)
  return metrics
}

import { expect, type Locator } from '@playwright/test'
import { setTimeout as wait } from 'node:timers/promises'
import type { DesktopSession } from './electron.fixture'
import {
  distribution,
  navigationObserver,
  navigationReady,
} from './masked-navigation-native.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { MASK_DESCRIPTOR_VEC4S, MASK_GPU_TEXTURE_WIDTH } from '../src/shared/masks-gpu'

/** Match the selected root's actual GL parameters, not the slider label. The
 * first vec4 of each descriptor is geometry. Track full and partial uploads. */
export async function measureLocalControl(
  session: DesktopSession,
  photoId: string,
  id: string,
  name: 'Exposure' | 'Saturation' | 'Texture',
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
  const trace = await slider.evaluateHandle(
    (el, { control, index, stride, name, revision }) => {
      const range = el as HTMLInputElement
      const main = () => document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
      const initial = main()
      const gl = initial.getContext('webgl2')!
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      const adapter = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      const inputs: { value: number; at: number; seen?: number }[] = []
      const proto = WebGL2RenderingContext.prototype
      const upload = proto.texImage2D
      const sub = proto.texSubImage2D
      let value = NaN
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
        if (index >= start && index < start + length) value = data[offset + index - start]
      }
      proto.texImage2D = function (...args: unknown[]) {
        record(this, args, false)
        return Reflect.apply(upload, this, args)
      }
      proto.texSubImage2D = function (...args: unknown[]) {
        record(this, args, true)
        return Reflect.apply(sub, this, args)
      }
      const press = (e: Event) => {
        if (!e.isTrusted) return
        down = performance.now()
        for (const m of readDiagnostics()) performance.clearMarks(m.name)
        control.startCounts()
      }
      const input = (e: Event) => {
        if (down && !up && e.isTrusted)
          inputs.push({ at: performance.now(), value: Math.fround(range.valueAsNumber) })
      }
      const release = (e: Event) => {
        if (!e.isTrusted || !down) return
        up = performance.now()
        active = counts()
        bytes = writes = bitmapBytes = bitmapWrites = 0
        control.startCounts()
      }
      range.addEventListener('pointerdown', press, true)
      range.addEventListener('input', input, true)
      window.addEventListener('pointerup', release, true)
      const painted = async (c: HTMLCanvasElement) => {
        const serial = c.dataset.presentationSerial
        // A Texture commit can first mount a non-editable bitmap canvas.
        if (c.dataset.backend !== 'webgl2' || c.dataset.editing !== 'ready') return
        const released = !!up
        const sample = inputs.find((i) => i.value === value)
        if (!serial || (!released && (!sample || c !== initial || name === 'Texture'))) return
        await control.fence(c)
        await new Promise(requestAnimationFrame)
        if (
          c !== main() ||
          getComputedStyle(c).visibility !== 'visible' ||
          document.hidden ||
          c.dataset.presentationSerial !== serial ||
          c.dataset.comparison !== 'after'
        )
          return
        if (!released && !up && sample) sample.seen ??= performance.now()
        if (
          released &&
          !normal &&
          c.dataset.frameGeometryRevision === String(revision) &&
          c.dataset.editing === 'ready' &&
          c.dataset.gesturing === 'false' &&
          (name === 'Texture'
            ? !!c.dataset.maskedTextureKey &&
              c.dataset.maskedTextureKey === c.dataset.preparedMaskKey
            : value === inputs.at(-1)?.value || c !== initial)
        )
          normal = performance.now()
      }
      const observer = new MutationObserver((records) => {
        if (down && !normal && records.some((r) => r.target === main())) void painted(main())
      })
      observer.observe(document.querySelector('[data-testid="preview-viewport"]')!, {
        subtree: true,
        attributes: true,
        attributeFilter: [
          'data-presentation-serial',
          'data-frame-geometry-revision',
          'data-editing',
        ],
      })
      return {
        read: async () => {
          while (!normal && performance.now() - up < 5000) await new Promise(requestAnimationFrame)
          return { inputs, down, up, normal, active, refine: counts(), adapter }
        },
        close: () => {
          observer.disconnect()
          proto.texImage2D = upload
          proto.texSubImage2D = sub
          range.removeEventListener('pointerdown', press, true)
          range.removeEventListener('input', input, true)
          window.removeEventListener('pointerup', release, true)
        },
      }
    },
    {
      control,
      name,
      index: (6 + ordinal * MASK_DESCRIPTOR_VEC4S) * 4 + (name === 'Exposure' ? 4 : 10),
      stride: MASK_GPU_TEXTURE_WIDTH,
      revision: before.revision + 1,
    },
  )
  try {
    await sweep(session, x, y)
    await navigationReady(page, photoId, before.revision + 1)
    const { inputs, down, up, normal, ...counts } = await trace.evaluate((t) => t.read())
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
    const responses = inputs.filter((i) => i.seen)
    const times = [down, ...responses.map((i) => i.seen!), up]
    return {
      ...counts,
      name,
      inputs: inputs.length,
      responses: responses.length,
      durationMs: up - down,
      latencyMs: responses.length ? distribution(responses.map((i) => i.seen! - i.at)) : null,
      longestSilenceMs: Math.max(...times.slice(1).map((t, i) => t - times[i])),
      lastInputToNormalMs: normal - inputs.at(-1)!.at,
    }
  } finally {
    await trace.evaluate((t) => t.close())
    await control.evaluate((o) => o.close())
    await trace.dispose()
    await control.dispose()
  }
}

async function sweep({ page }: DesktopSession, x: number, y: number) {
  await page.mouse.down()
  try {
    const start = performance.now()
    for (let i = 0; i < 24; i++) {
      const delay = start + (i * 1000) / 60 - performance.now()
      if (delay > 0) await wait(delay)
      await page.mouse.move(x + (i + 1) * 2, y)
    }
  } finally {
    await page.mouse.up()
  }
}

/** Depth focus and radius currently submit on release. Observe the actual
 * photograph request, not the outline, map or adjustment chrome. */
export async function measureDepthControl(
  session: DesktopSession,
  slider: Locator,
  focus: boolean,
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
  const trace = await page.evaluateHandle((id) => {
    const main = () => document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
    let down = 0,
      up = 0,
      last = 0,
      moves = 0,
      normal = 0
    const press = (e: PointerEvent) => {
      if (e.isTrusted) down = performance.now()
    }
    const move = (e: PointerEvent) => {
      if (e.isTrusted && down && !up && e.buttons) {
        moves++
        last = performance.now()
      }
    }
    const release = (e: PointerEvent) => {
      if (e.isTrusted) up = performance.now()
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', release, true)
    let changed = false
    const sample = () => {
      const c = main(),
        d = c?.dataset
      if (!up && d?.previewRequestId && d.previewRequestId !== id) changed = true
      if (
        up &&
        d?.previewRequestId &&
        d.previewRequestId !== id &&
        d.completedEditSerial &&
        d.requestedSerial === d.completedEditSerial &&
        d.presentedSourceIdentity === d.requestedSourceIdentity &&
        d.quality === 'normal' &&
        getComputedStyle(c).visibility === 'visible' &&
        document.querySelector<HTMLElement>('[data-testid="depth-surface"]')?.dataset.ready ===
          'true'
      )
        normal = performance.now()
      else if (performance.now() - down < 60000 || !down) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    return async () => {
      while (!normal && performance.now() - down < 60000) await new Promise(requestAnimationFrame)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', release, true)
      return { moves, changed, down, up, normal, last }
    }
  }, id)
  await sweep(session, x, y)
  await expect(main).not.toHaveAttribute('data-preview-request-id', id!, { timeout: 30000 })
  const result = await trace.evaluate((read) => read())
  await trace.dispose()
  expect(result.changed).toBe(false)
  expect(result.moves).toBeGreaterThan(0)
  expect(result.normal).toBeGreaterThan(result.up)
  return {
    control: focus ? 'focus' : 'radius',
    inputs: result.moves,
    responses: 0,
    latencyMs: null,
    longestSilenceMs: result.up - result.down,
    lastInputToNormalMs: result.normal - result.last,
  }
}

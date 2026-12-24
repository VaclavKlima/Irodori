import { distribution } from './masked-navigation-native.helpers'
import type { DesktopSession } from './electron.fixture'
import type { DisplayPreview } from '../src/shared/contracts'
import type { DepthSurfaceSnapshot, DepthTarget } from '../src/shared/depth-blur'

export interface PhotoPaint {
  request?: string
  url?: string
  stack?: string
  source?: string
  revision: number
  serial: number
  target: number
  at: number
}

export interface RenderedRecipe {
  photoId: string
  request: string
  url: string
  source: string
  stack?: string
  revision: number
  control: string
  value?: number
}

/** Join the painted asset, not the current edit history, to the actual
 * resolved recipe. Keep the extra IPC out of the measured interval. */
export function matchesPaint(
  paint: PhotoPaint,
  recipe: RenderedRecipe,
  expected: Pick<RenderedRecipe, 'photoId' | 'revision' | 'control' | 'value'> & { target: number },
) {
  return (
    Number.isSafeInteger(paint.serial) &&
    paint.serial > 0 &&
    paint.target === expected.target &&
    recipe.photoId === expected.photoId &&
    recipe.control === expected.control &&
    recipe.revision === expected.revision &&
    paint.revision === recipe.revision &&
    !!paint.request &&
    paint.request === recipe.request &&
    !!paint.url &&
    paint.url === recipe.url &&
    !!recipe.source &&
    paint.source === recipe.source &&
    paint.stack === recipe.stack &&
    Number.isFinite(recipe.value) &&
    Math.fround(recipe.value!) === expected.value
  )
}

/** Depth frames and depth surfaces are authenticated by the service with
 * the same draft, revision, grid and generation. Capture the surface's
 * resolved edit, not the input to the control action. Raster replacements
 * carry the ordered recipe consumed by the prepared stack. */
export function observeRecipes({ app }: DesktopSession, control: string, root?: string) {
  return app.evaluateHandle(
    ({ ipcMain }, { control, root }) => {
      type Handler = (...args: unknown[]) => unknown
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const originals = new Map<string, Handler>()
      const frames: { recipe: RenderedRecipe; depth?: string }[] = []
      const values = new Map<string, number>()
      const key = (t: DepthTarget) =>
        JSON.stringify([t.photoId, t.draftId, t.expectedRevision, t.gridIdentity, t.generation])
      for (const channel of root
        ? ['preview:hdr', 'preview:cached', 'preview:request', 'preview:editing']
        : ['depth:frame', 'depth:surface']) {
        const original = handlers.get(channel)!
        originals.set(channel, original)
        handlers.set(channel, async (...args) => {
          const reply = (await original(...args)) as {
            preview?: DisplayPreview
            result?: DisplayPreview | DepthSurfaceSnapshot
          }
          const depth = args[1] as DepthTarget
          if (channel === 'depth:surface') {
            const result = reply.result as DepthSurfaceSnapshot | undefined
            if (result?.edit && result.generation === depth.generation)
              values.set(
                key(depth),
                control === 'focus' ? result.edit.controls.far : result.edit.controls.background,
              )
          } else {
            const p = (root ? reply.preview : reply.result) as DisplayPreview | undefined
            if (p?.linear && args[3] !== 'draft-source' && p.requestId === args[2]) {
              const m = p.adjustments?.localMasks?.find((m) => m.id === root)
              const stack = p.preparedMaskStack?.key
              frames.push({
                depth: root ? undefined : key(depth),
                recipe: {
                  photoId: p.photoId,
                  request: p.requestId,
                  url: p.url,
                  revision: p.settingsRevision ?? 0,
                  source: root
                    ? p.url
                    : `${p.linear.url}:${p.linear.sha256}${stack ? `-texture-${stack}` : ''}`,
                  stack,
                  control,
                  value:
                    m &&
                    (control === 'Exposure'
                      ? m.light.exposureEv
                      : control === 'Saturation'
                        ? m.color.saturation
                        : m.texture),
                },
              })
            }
          }
          return reply
        })
      }
      return {
        read: () =>
          frames.map(({ recipe, depth }) =>
            depth ? { ...recipe, value: values.get(depth) } : recipe,
          ),
        close: () => {
          for (const [channel, original] of originals) handlers.set(channel, original)
        },
      }
    },
    { control, root },
  )
}

/** Execute inside the renderer. checkVisibility includes hidden ancestors,
 * display:none, content-visibility and opacity, unlike visibility alone. */
export function photoVisibility() {
  const visible = (c: Element) =>
    c.isConnected &&
    !document.hidden &&
    c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    (!(c instanceof HTMLCanvasElement) || (c.width > 0 && c.height > 0))
  const sample = (viewport: Element, photoId: string) => {
    const surfaces = Array.from(
      viewport.querySelectorAll<HTMLElement>(
        '[data-testid="bitmap-handoff"],[data-testid="main-preview"],[data-testid="edited-view"],[data-testid="retained-preview"],[data-testid="preview-placeholder"],[data-fit-edit]',
      ),
    ).filter(visible)
    if (!surfaces.length) return 'blank'
    for (const c of surfaces) {
      const d = c.dataset
      const url = d.src ?? d.presentedSourceIdentity
      if (
        (d.fitEdit && JSON.parse(d.fitEdit).photoId !== photoId) ||
        (d.photoId && d.photoId !== photoId) ||
        (url?.startsWith('irodori-photo://library/') &&
          !url.startsWith(`irodori-photo://library/${photoId}/`))
      )
        return 'stale'
    }
    if (surfaces.every((c) => c.dataset.testid === 'preview-placeholder')) return 'placeholder'
    return surfaces.some((c) => c.dataset.testid === 'main-preview') ? 'main' : 'held'
  }
  return { visible, sample }
}

export interface PhotoInput {
  id: number
  at: number
  value: number
  seen?: number
}

/** Runs in the renderer. Feed only draws that have survived a GPU completion
 * and a following animation frame. A stale input with a repeated value must
 * not acquire a new timestamp because it completed after a reversal. */
export function feedbackTimeline() {
  const inputs: PhotoInput[] = []
  const submissions = new Map<string, number>()
  let latest = -1,
    serial = 0
  let up = 0,
    down = 0,
    firstFinal = 0,
    normal = 0,
    stale = 0,
    hidden = 0,
    moves = 0
  return {
    press(at: number) {
      down = at
    },
    move() {
      moves++
    },
    input(at: number, value: number) {
      if (down && !up && Number.isFinite(value) && inputs.at(-1)?.value !== value)
        inputs.push({ id: inputs.length + 1, at, value })
      return inputs.at(-1)?.id
    },
    release(at: number) {
      up = at
    },
    // Bind once at submission, not when a fence resolves or the next RAF
    // samples the canvas. A returning value cannot adopt an older draw.
    submitted(stamp: string, value: number, origin = inputs.at(-1)?.id) {
      if (!submissions.has(stamp))
        submissions.set(stamp, origin && inputs[origin - 1]?.value === value ? origin : -1)
      return submissions.get(stamp)!
    },
    paint(id: number, draw: number, at: number, settled = false) {
      const sample = inputs[id - 1]
      if (!sample || draw <= serial || normal) return
      serial = draw
      if (id < latest) {
        stale++
        return
      }
      if (id === inputs.length && up) {
        firstFinal ||= at
        if (settled) normal = at
      }
      if (id === latest) return
      latest = id
      if (!up) sample.seen = at
    },
    reject() {
      stale++
    },
    blank() {
      hidden++
    },
    finish() {
      return {
        inputs,
        down,
        up,
        moves,
        normal,
        firstFinal: inputs.at(-1)?.seen ?? firstFinal,
        stale,
        hidden,
      }
    },
  }
}

export function feedbackMetrics(trace: ReturnType<ReturnType<typeof feedbackTimeline>['finish']>) {
  const { inputs, down, up, normal, firstFinal, hidden, stale, moves } = trace
  const replies = inputs.filter((i) => i.seen !== undefined)
  const times = [down, ...replies.map((i) => i.seen!), up]
  const reversal = inputs.findIndex(
    (i, n) =>
      n >= 2 && (i.value - inputs[n - 1].value) * (inputs[n - 1].value - inputs[n - 2].value) < 0,
  )
  const response = reversal < 0 ? undefined : inputs.slice(reversal).find((i) => i.seen)
  const last = inputs.at(-1)?.at
  return {
    moves,
    inputs: inputs.length,
    responses: replies.length,
    unmatched: inputs.length - replies.length,
    matchedIds: replies.map((i) => i.id),
    durationMs: up - down,
    updatesPerSecond: (replies.length * 1000) / (up - down),
    latencyMs: replies.length ? distribution(replies.map((i) => i.seen! - i.at)) : null,
    longestSilenceMs: Math.max(...times.slice(1).map((t, i) => t - times[i])),
    reversalMs: response ? response.seen! - inputs[reversal].at : null,
    lastInputToPreviewMs: last && firstFinal ? firstFinal - last : null,
    lastInputToNormalMs: last && normal ? normal - last : null,
    releaseToNormalMs: normal ? normal - up : null,
    hiddenFrames: hidden,
    staleFrames: stale,
  }
}

export async function workingSet({ app }: DesktopSession) {
  return app.evaluateHandle(({ app }) => {
    let peakKiB = 0
    const timer = setInterval(() => {
      peakKiB = Math.max(
        peakKiB,
        app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
      )
    }, 100)
    return () => {
      clearInterval(timer)
      return peakKiB
    }
  })
}

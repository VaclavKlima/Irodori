import type { Locator } from '@playwright/test'
import type { InteractiveFit } from '../src/shared/edited-view'

interface Receipt {
  element: object
  source: string
  revision: string
  generation: string
  serial: string
  geometry: string
}

/** Executed in the page and in the deterministic negative controls. A
 * source URL on a different (possibly hidden) canvas grants no authority. */
export function fitPaint() {
  const same = (a: Receipt, b: Receipt) =>
    a.element === b.element &&
    !!a.serial &&
    a.serial === b.serial &&
    a.source === b.source &&
    a.revision === b.revision &&
    a.generation === b.generation &&
    a.geometry === b.geometry
  const classify = (
    previous: Receipt[],
    current: Receipt,
    id: string,
    revision: string,
    generation: string,
  ) => {
    if (previous.some((before) => same(before, current))) return 'held'
    if (
      current.source === id &&
      current.revision === revision &&
      current.generation === generation &&
      Number(current.serial) > 0
    )
      return 'correct'
    return 'stale'
  }
  const visible = (el: Element) =>
    !document.hidden &&
    el.isConnected &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  const surfaces = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="edited-view"],[data-testid="main-preview"],[data-testid="retained-preview"],[data-testid="bitmap-handoff"],[data-testid="preview-placeholder"]',
      ),
    )
      .filter(visible)
      .map((element) => {
        const d = element.dataset
        const early = d.testid === 'edited-view'
        // The presentation cache publishes an independent receipt before
        // native upload. Never join its source to a later native serial.
        const cached =
          d.testid === 'main-preview' && !!d.cachedFencedAt && !d.presentedSourceIdentity
        const source = early
          ? d.photoId
          : (cached ? d.cachedSourceIdentity : (d.presentedSourceIdentity ?? d.src))?.match(
              /\/library\/([^/]+)\//,
            )?.[1]
        return {
          element,
          source: source ?? '',
          revision:
            (early
              ? d.revision
              : cached
                ? d.cachedSettingsRevision
                : (d.presentedSettingsRevision ?? d.frameGeometryRevision)) ?? '',
          generation: (cached ? d.cachedTargetGeneration : d.targetGeneration) ?? '',
          serial:
            (early ? d.fencedAt : cached ? d.cachedPresentationSerial : d.presentationSerial) ?? '',
          geometry: [
            element.clientWidth,
            element.clientHeight,
            element.getAttribute('width'),
            element.getAttribute('height'),
            devicePixelRatio,
          ].join(':'),
          via: early ? d.cache : cached ? 'gpu' : 'native',
          completed:
            early ||
            cached ||
            (d.testid === 'main-preview' &&
              d.quality === 'normal' &&
              d.completedEditSerial === d.requestedSerial),
        }
      })
  // Keep the dwell integral separate from the two-sample hit decision.
  const timeline = (
    start: number,
    interval: number,
    previous: Receipt[],
    id: string,
    revision: string,
    generation: string,
  ) => {
    type Frame = Receipt & { completed: boolean; via?: string }
    let last = start
    let pending: Frame | undefined
    let first: number | undefined, via: string | undefined, serial: string | undefined
    const time = { blankMs: 0, heldMs: 0, staleMs: 0, correctMs: 0 }
    let bucket: keyof typeof time = previous.length ? 'heldMs' : 'blankMs'
    let stale = 0,
      held = 0
    return {
      sample(now: number, frames: Frame[]) {
        // A newly observed surface says nothing about the time before this RAF.
        time[bucket] += Math.min(now, start + interval) - last
        last = now
        let current: Frame | undefined
        let wrong = false
        for (const frame of frames) {
          const state = classify(previous, frame, id, revision, generation)
          if (state === 'held') continue
          if (state === 'stale' || !frame.completed) wrong = true
          else current = frame
        }
        bucket = !frames.length ? 'blankMs' : wrong ? 'staleMs' : current ? 'correctMs' : 'heldMs'
        if (wrong) {
          stale++
          current = undefined
        } else if (bucket === 'heldMs') held++
        if (
          current &&
          pending &&
          same(pending, current) &&
          first === undefined &&
          now - start <= interval
        ) {
          first = now - start
          via = current.via
          serial = current.serial
        }
        pending = current
        return now - start < interval
      },
      result: () => ({
        ...time,
        first,
        via,
        serial,
        missed: first === undefined,
        stale,
        held,
        elapsed: last - start,
      }),
    }
  }
  return { classify, same, visible, surfaces, timeline }
}

/** The receipt and the matching graph must both survive the confirming
 * paint. Do not retain the worker's pixel buffer for an extra frame. */
export async function selectColdFit(button: Locator, id: string, revision: string) {
  const witness = await button.page().evaluateHandle(fitPaint)
  try {
    return await button.evaluate(
      async (button, { witness, id, revision }) => {
        const { visible, same, surfaces, classify } = witness
        let offer: Omit<InteractiveFit, 'pixels'> | undefined
        const stop = window.irodori.onInteractiveFit((fit) => {
          if (fit.photoId !== id || String(fit.revision) !== revision) return
          const {
            photoId,
            sourceSha256,
            requestId,
            revision: rev,
            viewport,
            dpr,
            target,
            histogram,
          } = fit
          offer = {
            photoId,
            sourceSha256,
            requestId,
            revision: rev,
            viewport,
            dpr,
            target,
            histogram,
          }
        })
        const graphMatches = (fit: NonNullable<typeof offer>) => {
          const graph = document.querySelector<HTMLElement>('[data-preview-samples]')
          const bins = fit.histogram?.rgb
          if (
            !graph ||
            !bins ||
            !visible(graph) ||
            Number(graph.dataset.previewSamples) !== fit.histogram?.visiblePixels
          )
            return false
          const max = Math.max(1, ...bins.flat())
          const paths = graph.querySelectorAll('svg path[d]')
          return (
            paths.length === 3 &&
            bins.every(
              (values, c) =>
                paths[c].getAttribute('d') ===
                `M0,96 ${values.map((n, i) => `L${(i * 256) / values.length},${96 - (n / max) * 94}`).join(' ')} L255,96Z`,
            )
          )
        }
        const read = () => {
          const fit = offer
          if (!fit || !fit.histogram || fit.dpr !== devicePixelRatio) return
          const quick = surfaces().find((s) => s.via === 'interactive-fit')
          const main = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
          if (
            !quick ||
            classify([], quick, id, revision, String(fit.target.generation)) !== 'correct' ||
            fit.requestId !== main?.dataset.previewRequestId
          )
            return
          const c = quick.element as HTMLCanvasElement
          const { width, height } = fit.viewport
          if (
            c.clientWidth !== Math.round(width) ||
            c.clientHeight !== Math.round(height) ||
            c.width !== Math.round(width * fit.dpr) ||
            c.height !== Math.round(height * fit.dpr) ||
            c.getContext('webgpu')?.getConfiguration()?.colorSpace !== fit.target.colorSpace ||
            !graphMatches(fit)
          )
            return
          return quick
        }
        const started = performance.now()
        try {
          ;(button as HTMLButtonElement).click()
          while (performance.now() - started < 15000) {
            await new Promise(requestAnimationFrame)
            const first = read()
            if (!first) continue
            const display = await window.irodori.getDisplayState()
            await new Promise(requestAnimationFrame)
            const next = read()
            if (next && same(first, next) && String(display.generation) === next.generation)
              return {
                started,
                firstMs: performance.now() - started,
                serial: next.serial,
                target: next.generation,
              }
          }
          throw new Error('No confirmed Fit and matching histogram on the cold RAW miss.')
        } finally {
          stop()
        }
      },
      { witness, id, revision },
    )
  } finally {
    await witness.dispose()
  }
}

/** Passed into the renderer. The same one-second -3 → +3 EV gesture
 * includes both endpoints at either rate; a skipped slot is never replayed. */
export function hdrCadence() {
  const exposure = (slot: number, hz: number) => +((6 * slot) / (hz - 1) - 3).toFixed(2)
  const score = (
    paints: Map<number, number>,
    issued: Map<number, { id: number; at: number }>,
    end: number,
  ) => {
    const seen = new Set<number>()
    const live: [number, number][] = []
    const drain: [number, number][] = []
    for (const [serial, latency] of paints) {
      const input = issued.get(serial)
      if (!input || seen.has(input.id)) continue
      seen.add(input.id)
      const phase = input.at + latency < end ? live : drain
      phase.push([input.id, latency])
    }
    return { live, drain }
  }
  return { exposure, score }
}

/** Runs in the renderer. A mutation is an invitation to sample, never a paint.
 * The curve can arrive later, but must still belong to a visible image. */
export function hdrPaintObserver() {
  const visible = (el: Element) =>
    !document.hidden &&
    el.isConnected &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  return (
    canvas: HTMLElement,
    histogram: HTMLElement,
    queue: Pick<GPUQueue, 'onSubmittedWorkDone'>,
  ) => {
    const d = canvas.dataset
    const images = new Map<number, number>()
    const curves = new Map<number, number>()
    const pending = new Set<Promise<void>>()
    const samples = new Map<
      number,
      { start: number; source: string; target: string; key: string }
    >()
    const paint = (serial: number, fence: Promise<void>) => {
      const sample = samples.get(serial)
      if (!sample || curves.has(serial)) return
      const task = fence.then(
        () =>
          new Promise<void>((done) => {
            requestAnimationFrame(() => {
              if (
                visible(canvas) &&
                Number(d.completedEditSerial) === serial &&
                sample.source === d.presentedSourceIdentity &&
                sample.target === d.targetGeneration &&
                sample.key === d.displayedAnalysisKey
              ) {
                const now = performance.now() - sample.start
                if (!images.has(serial)) images.set(serial, now)
                const plot = histogram.querySelector<SVGSVGElement>('svg[role="slider"]')
                if (
                  plot &&
                  visible(plot) &&
                  plot.querySelector('path[d]') &&
                  sample.key === d.analysisKey &&
                  Number(d.analysisSerial) === serial &&
                  Number(histogram.dataset.editSerial) === serial &&
                  Number(plot.dataset.curveEditSerial) === serial &&
                  !curves.has(serial)
                )
                  curves.set(serial, now)
              }
              done()
            })
          }),
      )
      pending.add(task)
      void task.then(() => pending.delete(task))
    }
    const observer = new MutationObserver(() => {
      const serial = Number(d.completedEditSerial)
      if (images.has(serial)) paint(serial, Promise.resolve())
    })
    observer.observe(histogram, {
      attributes: true,
      subtree: true,
      attributeFilter: ['data-edit-serial', 'data-curve-edit-serial'],
    })
    return {
      images,
      curves,
      complete(serial: number, start: number) {
        const {
          presentedSourceIdentity: source,
          targetGeneration: target,
          displayedAnalysisKey: key,
        } = d
        if (!source || !target || !key || samples.has(serial)) return
        samples.set(serial, { source, target, key, start })
        paint(serial, queue.onSubmittedWorkDone())
      },
      async finish() {
        // A final curve may be committed during the image fence.
        await Promise.all(pending)
        observer.disconnect()
        await Promise.all(pending)
      },
    }
  }
}

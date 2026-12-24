import type { fitPaint } from './fit-paint.helpers'

/** Evaluated in the page. Only the renderer clock is used for paint
 * intervals. A call may have an early frame and still be superseded. */
export function agentFeedback(witness: ReturnType<typeof fitPaint>) {
  type Row = {
    photoId: string
    revision: number
    start: number
    outcome: 'pending' | 'offscreen' | 'superseded' | 'failed' | 'missing' | 'native'
    previewMs?: number
    via?: string
    nativeMs?: number
    graphMs?: number
  }
  const rows: Row[] = []
  const pending = new Map<string, Row>()
  let raf = 0
  const sample = () => {
    for (const f of witness.surfaces()) {
      const row = pending.get(f.source)
      if (
        !row ||
        row.revision !== Number(f.revision) ||
        !f.completed ||
        !f.generation ||
        !(Number(f.serial) > 0)
      )
        continue
      const elapsed = performance.now() - row.start
      row.previewMs ??= elapsed
      row.via ??= f.via
      const d = f.element.dataset
      if (
        f.via === 'native' &&
        d.editing === 'ready' &&
        d.requestedSourceIdentity === d.presentedSourceIdentity &&
        d.requestedEpoch === d.presentedEpoch
      ) {
        row.nativeMs ??= elapsed
        row.outcome = 'native'
        if (
          d.analysisKey &&
          d.analysisKey === d.displayedAnalysisKey &&
          document.querySelectorAll('#histogram svg[data-animating="false"] path[d]').length === 3
        )
          row.graphMs ??= elapsed
      }
    }
    raf = requestAnimationFrame(sample)
  }
  sample()
  return {
    begin(photoId: string, revision: number, onScreen: boolean) {
      const previous = pending.get(photoId)
      if (previous?.outcome === 'pending') previous.outcome = 'superseded'
      pending.delete(photoId)
      const row: Row = {
        photoId,
        revision,
        start: performance.now(),
        outcome: onScreen ? 'pending' : 'offscreen',
      }
      rows.push(row)
      if (onScreen) pending.set(photoId, row)
    },
    fail() {
      const row = rows.at(-1)!
      row.outcome = 'failed'
      pending.delete(row.photoId)
    },
    read: () =>
      rows.map((r) => ({ ...r, outcome: r.outcome === 'pending' ? 'missing' : r.outcome })),
    close: () => cancelAnimationFrame(raf),
  }
}

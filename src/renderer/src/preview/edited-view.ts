import { editedHistogramCount, type EditedViewRef } from '../../../shared/edited-view'
import { diskViewRef, type EditedView } from '../../../shared/edited-recipe'
import { contentRgbHistogram } from '../../../shared/rgb-histogram'
import type { DisplayTarget } from '../../../shared/hdr'
import { editedViewOwners, liveRendererImageBytes } from './hdr-preview-resources'
export {
  diskViewRef,
  editedRecipe,
  editedView,
  type EditedRecipe,
  type EditedView,
} from '../../../shared/edited-recipe'

export function restoredHistogram(bins: Uint32Array | undefined, target: DisplayTarget) {
  if (!bins) return
  const histogram = contentRgbHistogram(target)
  histogram.visiblePixels = editedHistogramCount(bins)
  for (let c = 0; c < 3; c++) histogram.rgb[c] = Array.from(bins.subarray(c * 512, (c + 1) * 512))
  return histogram
}

/** Keep the IPC copies charged independently until main finishes the write.
 * A fresh Fit also owns its pixels; a native recovery plane is already charged. */
export async function saveEditedView(
  ref: EditedViewRef,
  data: Uint8Array,
  histogram: EditedView['histogram'],
  provisional?: true,
) {
  const owner = editedViewOwners.register(() => ({
    ramBytes: data.byteLength * (provisional ? 4 : 3),
    vramBytes: 0,
  }))
  try {
    const bins = histogram && new Uint32Array(histogram.rgb.flat())
    await window.irodori.saveEditedView(ref, data, bins, provisional)
  } finally {
    owner.release()
  }
}

// Coalesce repeated draws and slider commits. The supplier only lends the matching
// recovery plane for the synchronous bridge copy; it may be recycled immediately.
let saving = false
let pendingSave: (() => void) | undefined
export function persistEditedView(
  view: EditedView,
  ramLimit: number,
  pixels: () => Uint8Array | undefined,
) {
  if (view.scaled) return () => {}
  let cancelled = false
  let ready = false
  const start = () => {
    if (!ready || saving || pendingSave !== start) return
    pendingSave = undefined
    saving = true
    void Promise.all([diskViewRef(view), window.irodori.getResourcePolicy(null)])
      .then(async ([ref, policy]) => {
        const bytes = view.width * view.height * 8
        if (
          cancelled ||
          pendingSave ||
          view.dpr !== (window.devicePixelRatio || 1) ||
          liveRendererImageBytes().ramBytes + bytes * 3 >
            Math.min(ramLimit, policy.ram.effectiveBytes)
        )
          return
        const data = pixels()
        if (data?.byteLength !== bytes) return
        await saveEditedView(ref, data, view.histogram)
      })
      .catch(() => undefined)
      .finally(() => {
        saving = false
        pendingSave?.()
      })
  }
  pendingSave = start
  const timer = setTimeout(() => {
    ready = true
    start()
  }, 350)
  return () => {
    cancelled = true
    if (pendingSave === start) pendingSave = undefined
    clearTimeout(timer)
  }
}

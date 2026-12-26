import { useEffect } from 'react'
import type { Photo } from '../../../shared/contracts'
import type { EditState } from '../../../shared/edits'
import type { EditorPreviewPolicy } from '../../../shared/editor-preview-policy'
import type { DisplayTarget } from '../../../shared/hdr'
import { sameAdjustments } from '../../../shared/adjustments'
import { hasMaskAdjustments, maskHasEdges, resolveMasks } from '../../../shared/masks'
import { mapMaskCoverage, maskCoverageNodes } from '../../../shared/masks-gpu'
import { diskViewRef, editedRecipe, editedView, restoredHistogram } from '../preview/edited-view'
import { constrain, INITIAL_VIEW, type Size, type View } from '../preview/geometry'
import { hdrDevice } from '../preview/hdr-device'
import { HdrPresenter } from '../preview/hdr-presenter'
import {
  editedViewOwners,
  liveRendererImageBytes,
  presentationCache,
  sourceCache,
} from '../preview/hdr-preview-resources'
import { hdrWorkingFrame } from './useWorkingPreview'

interface Lookahead {
  parent?: string
  current: Photo | null
  adjacent?: Photo
  state: EditState | null
  toggle?: string
  policy: EditorPreviewPolicy
  target: DisplayTarget
  viewport: Size
  view: View
}

/** Speculation owns a separate, read-only snapshot. It cannot change selection,
 * publish analysis or authorize a view until the real edit state matches. */
async function prepare(
  { parent, current, adjacent, state, toggle, policy, target, viewport, view }: Lookahead,
  signal: AbortSignal,
) {
  const photo = toggle ? current : adjacent
  if (!parent || !photo || !state || !policy.presentationCache) return
  const original = toggle ? state : await window.irodori.getEditRecipe(photo.id)
  signal.throwIfAborted()
  const selected = toggle && original.settings.maskStack.find((mask) => mask.id === toggle)
  if (toggle && !selected) return
  const settings = selected
    ? {
        ...original.settings,
        maskStack: original.settings.maskStack.map((m) =>
          m === selected ? { ...m, enabled: !m.enabled } : m,
        ),
      }
    : original.settings
  const recipe = editedRecipe(photo, { ...original, settings })
  if (!recipe) return
  const requested = toggle ? view : INITIAL_VIEW
  const candidate = editedView(recipe, viewport, requested, target, window.devicePixelRatio || 1)
  if (!candidate || candidate.scaled) return
  if (presentationCache.hasEdited(candidate.key)) return 'resident'
  const device = await hdrDevice()
  const { vendor, architecture, description, device: name } = device.adapterInfo
  const resources = await window.irodori.getResourcePolicy({
    vendor,
    architecture,
    description,
    device: name,
  })
  signal.throwIfAborted()
  const external = liveRendererImageBytes()
  const limits = {
    ramBytes: resources.ram.effectiveBytes - external.ramBytes,
    vramBytes: resources.vram.effectiveBytes - external.vramBytes,
    revision: resources.revision,
  }
  const bytes = candidate.width * candidate.height * 8
  if (limits.ramBytes < 4 * bytes || limits.vramBytes < 2 * bytes) return
  if (candidate.fit) {
    // No spare slot also means no speculative preparation. In particular
    // never turn a skipped lookup into a full opposite-eye render.
    if (presentationCache.bytes + bytes > presentationCache.budget) return
    const ref = await diskViewRef(candidate)
    if (signal.aborted) return
    const used = liveRendererImageBytes()
    if (
      used.ramBytes + 4 * bytes > resources.ram.effectiveBytes ||
      used.vramBytes + 2 * bytes > resources.vram.effectiveBytes
    )
      return
    const owner = editedViewOwners.register(() => ({ ramBytes: 4 * bytes, vramBytes: 2 * bytes }))
    try {
      const saved = await window.irodori.getEditedView(ref, true)
      signal.throwIfAborted()
      // A provisional frame already covers browsing. It must never enter
      // the exact presentation cache or displace native work speculatively.
      if (saved?.provisional) return 'fit-cache'
      const pixels = saved?.pixels
      if (pixels && pixels.byteLength === bytes) {
        const { width, height } = candidate
        const texture = device.createTexture({
          size: [width, height],
          format: 'rgba16float',
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
        })
        let retained = false
        try {
          device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 8 }, [
            width,
            height,
          ])
          await device.queue.onSubmittedWorkDone()
          signal.throwIfAborted()
          if (
            presentationCache.hasEdited(candidate.key) ||
            presentationCache.bytes + bytes > presentationCache.budget
          )
            return
          retained = presentationCache.retain(
            device,
            {
              key: ref.key,
              width,
              height,
              byteLength: bytes,
              editedView: { ...candidate, histogram: restoredHistogram(saved.bins, target) },
            },
            {
              surface: texture,
              width,
              height,
              serial: 1,
              quality: 'normal',
              completed: true,
              transient: false,
            },
          )
        } finally {
          if (!retained) texture.destroy()
        }
        return retained ? 'disk' : undefined
      }
    } finally {
      owner.release()
    }
  }
  // Browsing is an exact disk lookup only. Do not fetch PNGs or start a
  // full RAW job speculatively on a miss. A deliberate eye prediction
  // uses the current photo's already confirmed snapshot.
  if (!toggle) return
  if (limits.ramBytes < 512 * 1024 ** 2 || limits.vramBytes < 1024 ** 3) return
  const masks = resolveMasks(settings.maskStack, state.maskContent ?? [], state.maskBases ?? [])
  const maskIds = masks
    .filter((m) => m.enabled && hasMaskAdjustments(m))
    .flatMap((m) => maskCoverageNodes(m))
    .filter((n) => maskHasEdges(n) || n.range)
    .map((n) => n.id)
  const token = crypto.randomUUID()
  let presenter: HdrPresenter | undefined
  const cancel = () => {
    presenter?.dispose()
    void window.irodori.cancelMaskCoverage(photo.id, token).catch(() => undefined)
    void window.irodori.releaseFullPreview(token).catch(() => undefined)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const coverage = maskIds.length
      ? await window.irodori.prepareMaskCoverage({
          photoId: photo.id,
          revision: original.revision,
          requestId: token,
          maskIds,
          ...(selected
            ? {
                mutation: {
                  operations: [{ kind: 'update', id: selected.id, enabled: !selected.enabled }],
                },
              }
            : {}),
        })
      : undefined
    signal.throwIfAborted()
    const frame = await window.irodori.prepareIdleView(
      parent,
      photo.id,
      original.revision,
      token,
      liveRendererImageBytes(),
      toggle,
    )
    if (
      !frame ||
      signal.aborted ||
      frame.photoId !== photo.id ||
      frame.requestId !== token ||
      frame.settingsRevision !== original.revision ||
      !frame.adjustments ||
      !sameAdjustments(frame.adjustments, { ...frame.adjustments, localMasks: masks })
    )
      return
    const parameters = {
      ...frame.adjustments,
      maskGeometry: frame.maskGeometry,
      localMasks: masks.map((m) =>
        mapMaskCoverage(m, (node) => ({
          ...node,
          preparedCoverage: coverage?.coverages[node.id],
          preparedRangeBase: coverage?.rangeBases?.[node.id],
        })),
      ),
    }
    const canvas = document.createElement('canvas')
    const confirmation = { revision: original.revision, settings: parameters, recipe }
    presenter = new HdrPresenter(
      canvas,
      target,
      policy,
      () => presenter?.dispose(),
      () => {},
    )
    presenter.setReadOnlyComparison(limits, undefined, sourceCache.captureMemory())
    presenter.setFirstSurfacePolicy(resources)
    presenter.setPresentationState(confirmation)
    presenter.setEditing(false, 0, null, confirmation)
    presenter.setWorking(hdrWorkingFrame(frame, frame.linear))
    const image = { width: frame.width, height: frame.height }
    presenter.draw(image, viewport, constrain(requested, image, viewport), parameters)
    await presenter.finishLookahead()
  } finally {
    signal.removeEventListener('abort', cancel)
    presenter?.dispose()
    await presenter?.whenDisposed
    await window.irodori.releaseFullPreview(token)
  }
  if (presentationCache.hasEdited(candidate.key)) return 'prepared'
}

export function usePreviewLookahead(options: Lookahead) {
  const { parent, current, adjacent, state, toggle, policy, target, viewport, view } = options
  useEffect(() => {
    if (!parent || !current || !state || (!toggle && !adjacent) || !policy.presentationCache) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(
      () => {
        if (document.visibilityState !== 'visible') return
        const start = performance.now()
        void prepare(
          { parent, current, adjacent, state, toggle, policy, target, viewport, view },
          signal,
        )
          .catch(() => (signal.aborted ? 'cancelled' : 'failed'))
          .then((result) => {
            const name = 'irodori.preview.lookahead'
            performance.clearMeasures(name)
            performance.measure(name, {
              start,
              detail: {
                kind: toggle ? 'mask' : 'adjacent',
                result: result ?? 'bypassed',
                revision: state.revision,
                maskId: toggle,
              },
            })
          })
      },
      toggle ? 450 : 1100,
    )
    const stop = () => {
      clearTimeout(timer)
      controller.abort()
    }
    for (const type of ['pointerdown', 'keydown', 'wheel', 'blur'])
      window.addEventListener(type, stop, { capture: true, passive: true, signal })
    return stop
  }, [parent, current, adjacent, state, toggle, policy, target, viewport, view])
}

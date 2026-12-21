import {
  fitViewportBytes,
  type FitViewport,
  type InteractiveFit,
} from '../../../shared/edited-view'

type Authorization = FitViewport & {
  photoId: string
  sourceSha256?: string
  requestId?: string
  revision: number
}

export function matchingFit(offer: InteractiveFit, expected: Authorization, dpr: number) {
  const { target, viewport } = expected
  const bytes = fitViewportBytes(expected)
  return (
    !!expected.requestId &&
    offer.requestId === expected.requestId &&
    offer.photoId === expected.photoId &&
    offer.sourceSha256 === expected.sourceSha256 &&
    offer.revision === expected.revision &&
    offer.dpr === dpr &&
    offer.dpr === expected.dpr &&
    offer.viewport.width === viewport.width &&
    offer.viewport.height === viewport.height &&
    offer.target.generation === target.generation &&
    offer.target.mode === target.mode &&
    offer.target.peak === target.peak &&
    offer.target.colorSpace === target.colorSpace &&
    offer.target.outputVersion === target.outputVersion &&
    offer.target.headroom === target.headroom &&
    offer.target.requested === target.requested &&
    offer.target.compositorMode === target.compositorMode &&
    !!offer.target.sdrCompatibility === !!target.sdrCompatibility &&
    bytes > 0 &&
    offer.pixels.byteLength === bytes
  )
}

/** The deadline releases native work, not the disk lookup. Only a real
 * miss can claim the single IPC delivery. Resolve the waiter without the
 * pixels so a cancelled promise cannot keep an uncharged plane alive. */
export function beginFitLookup(
  listen: (receive: (offer: InteractiveFit) => void) => () => void,
  matches: (offer: InteractiveFit) => boolean,
  reserve: (bytes: number) => (() => void) | undefined,
) {
  let finish!: (hit: boolean) => void
  const progress = new Promise<boolean>((resolve) => {
    finish = resolve
  })
  const deadline = setTimeout(() => finish(false), 120)
  let closed = false
  let wake: (() => void) | undefined
  let pending: { offer: InteractiveFit; release: () => void } | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  const discard = () => {
    clearTimeout(expiry)
    pending?.release()
    pending = undefined
  }
  const revalidate = () => {
    if (pending && !matches(pending.offer)) discard()
  }
  const close = (hit: boolean) => {
    if (closed) return
    closed = true
    unsubscribe()
    clearTimeout(deadline)
    finish(hit)
    discard()
    wake?.()
  }
  const expire = () => close(false)
  const unsubscribe = listen((offer) => {
    if (closed || !matches(offer)) return
    revalidate()
    if (pending) return
    const release = reserve(offer.pixels.byteLength)
    if (!release) return
    pending = { offer, release }
    expiry = setTimeout(expire, 30_000)
    wake?.()
  })
  return {
    progress,
    close,
    expire,
    revalidate,
    async miss() {
      finish(false)
      while (!closed) {
        revalidate()
        if (pending) {
          const { offer } = pending
          close(false)
          return offer
        }
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    },
  }
}

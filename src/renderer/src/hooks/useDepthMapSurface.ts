import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { DepthDraft, DepthSurfaceSnapshot } from '../../../shared/depth-blur'
import { DepthMapPresenter } from '../preview/depth-map-presenter'
import { loadFrame } from '../preview/frame-cache'
import { rendererImageResources } from '../preview/hdr-preview-resources'

type MapSource = DepthSurfaceSnapshot & { basePixels: Uint8Array<ArrayBuffer> }

async function unpackBase(snapshot: DepthSurfaceSnapshot) {
  const base = snapshot.edit.base
  const raw = atob(snapshot.words ?? '')
  if (raw.length !== base.width * base.height * 2)
    throw new Error('The depth map has an incorrect byte count.')
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== base.hash)
    throw new Error('The depth map pixels are damaged.')
  if (bytes.length % 4 === 0) return bytes
  const aligned = new Uint8Array(Math.ceil(bytes.length / 4) * 4)
  aligned.set(bytes)
  return aligned
}

/** Map/overlay navigation has no IPC dependency once the immutable source textures are ready. */
export function useDepthMapSurface(draft: DepthDraft, canvas: RefObject<HTMLCanvasElement | null>) {
  const { photoId, draftId, expectedRevision, gridIdentity, generation } = draft
  const target = useMemo(
    () => ({ photoId, draftId, expectedRevision, gridIdentity, generation }),
    [photoId, draftId, expectedRevision, gridIdentity, generation],
  )
  const latest = useRef(target)
  useLayoutEffect(() => {
    latest.current = target
  }, [target])
  const [source, setSource] = useState<MapSource>(),
    known = useRef<MapSource | undefined>(undefined)
  const [presenter, setPresenter] = useState<DepthMapPresenter>()
  const [photoOwner, setPhotoOwner] = useState<DepthMapPresenter>()
  const [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  const retry = () => {
    setError('')
    setPresenter(undefined)
    setAttempt((v) => v + 1)
  }
  const mapVisible = draft.view !== 'photo'
  useEffect(() => {
    if (!mapVisible) return
    let live = true
    const previous = known.current
    void (async () => {
      const value = await window.irodori.getDepthBlurSurface(target, previous?.edit.base.hash)
      const basePixels =
        previous?.edit.base.hash === value.edit.base.hash
          ? previous.basePixels
          : await unpackBase(value)
      if (!live) return
      const result = { ...value, words: undefined, basePixels }
      known.current = result
      setSource(result)
    })().catch((e) => {
      if (live) setError(String(e))
    })
    return () => {
      live = false
    }
  }, [target, mapVisible, attempt])
  const pixels = source?.basePixels
  useEffect(() => {
    if (!canvas.current || !pixels) return
    const abort = new AbortController()
    let owned: DepthMapPresenter | undefined
    void DepthMapPresenter.create(canvas.current, pixels, abort.signal, (message) => {
      if (!abort.signal.aborted) setError(message)
    })
      .then((value) => {
        if (abort.signal.aborted) {
          value.close()
          return
        }
        owned = value
        setPresenter(value)
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(String(e))
      })
    return () => {
      abort.abort()
      owned?.close()
    }
  }, [canvas, pixels, attempt])

  const wantsOverlay = draft.view === 'overlay'
  useEffect(() => {
    if (!presenter || !wantsOverlay || presenter === photoOwner) return
    const token = crypto.randomUUID(),
      abort = new AbortController()
    void (async () => {
      try {
        const frame = await window.irodori.requestDepthBlurOverlayPhoto(
          latest.current,
          token,
          rendererImageResources(),
        )
        abort.signal.throwIfAborted()
        const lease = await loadFrame(frame, abort.signal, false)
        try {
          await presenter.setPhoto(lease.bitmap)
        } finally {
          lease.release()
        }
        if (!abort.signal.aborted) setPhotoOwner(presenter)
      } finally {
        await window.irodori.releaseFullPreview(token)
      }
    })().catch((e) => {
      if (!abort.signal.aborted) setError(String(e))
    })
    return () => {
      abort.abort()
      void window.irodori.releaseFullPreview(token).catch(() => {})
    }
  }, [presenter, photoOwner, wantsOverlay])
  return {
    source,
    presenter,
    photoReady: !!presenter && presenter === photoOwner,
    error,
    setError,
    retry,
  }
}

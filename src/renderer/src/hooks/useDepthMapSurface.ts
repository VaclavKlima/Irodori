import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { DepthDraft, DepthSurfaceSnapshot, DepthView } from '../../../shared/depth-blur'
import { DepthMapPresenter } from '../preview/depth-map-presenter'
import { loadFrame, type FrameLease } from '../preview/frame-cache'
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
export function useDepthMapSurface(
  draft: DepthDraft,
  canvas: RefObject<HTMLCanvasElement | null>,
  requested: DepthView | undefined,
) {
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
  const mapVisible = draft.view === requested && draft.view !== 'photo'
  const needSource =
    mapVisible || (draft.owner === 'editor' && draft.view === 'photo' && requested === 'photo')
  useEffect(() => {
    if (!needSource) return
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
  }, [target, needSource, attempt])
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

  const overlayReady = !!presenter && presenter === photoOwner
  const needsPhoto = draft.view === 'overlay' && requested === 'overlay' && !overlayReady
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  useEffect(() => {
    if (!needsPhoto) return
    const token = crypto.randomUUID(),
      abort = new AbortController()
    let owned: FrameLease | undefined
    void (async () => {
      try {
        const frame = await window.irodori.requestDepthBlurOverlayPhoto(
          latest.current,
          token,
          rendererImageResources(),
        )
        abort.signal.throwIfAborted()
        const lease = await loadFrame(frame, abort.signal, false)
        if (abort.signal.aborted) {
          lease.release()
          return
        }
        owned = lease
        setBitmap(lease.bitmap)
      } finally {
        await window.irodori.releaseFullPreview(token)
      }
    })().catch((e) => {
      if (!abort.signal.aborted) setError(String(e))
    })
    return () => {
      abort.abort()
      if (owned) {
        owned.release()
        setBitmap(null)
      }
      void window.irodori.releaseFullPreview(token).catch(() => {})
    }
  }, [needsPhoto, attempt])
  useEffect(() => {
    if (!needsPhoto || !presenter || !bitmap) return
    let live = true
    void presenter.setPhoto(bitmap).then(
      () => {
        if (live) setPhotoOwner(presenter)
      },
      (e) => {
        if (live) setError(String(e))
      },
    )
    return () => {
      live = false
    }
  }, [needsPhoto, presenter, bitmap])
  return {
    source,
    presenter,
    overlayReady,
    error,
    setError,
    retry,
  }
}

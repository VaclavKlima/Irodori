import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { WorkingFrame } from '../../../shared/adjustments'
import type { DisplayPreview, LinearAsset } from '../../../shared/contracts'
import { frameByteLength, validateRasterPixels } from '../../../shared/preview-frame'
import { validateWhiteBalanceProfile } from '../../../shared/white-balance'
import { validateHdrAsset } from '../preview/hdr-stream'
import { imageResourceOwners } from '../preview/image-resource-owners'
import { useForegroundActivity } from './useForegroundActivity'

function previewWorkingIdentity(asset: LinearAsset | undefined): string {
  const masks = asset?.preparedMasks ?? asset?.hdr?.preparedMasks
  return `${asset?.url}:${asset?.sha256}${masks ? `-texture-${masks.key}` : ''}`
}

export function hdrWorkingFrame(result: DisplayPreview, asset: LinearAsset): WorkingFrame {
  if (!asset.hdr || !asset.url) throw new Error('Missing HDR working asset.')
  const hdr = { ...asset.hdr, url: asset.url }
  validateHdrAsset(hdr)
  if (
    hdr.width !== result.width ||
    hdr.height !== result.height ||
    hdr.byteLength !== asset.byteLength ||
    hdr.sha256 !== asset.sha256
  )
    throw new Error('HDR descriptor does not match its frame.')
  return {
    sourceRef: result.sourceRef,
    sourceSha256: asset.sha256,
    preparedMasks: asset.preparedMasks ?? asset.hdr.preparedMasks,
    identity: previewWorkingIdentity(asset),
    data: new Float32Array(0),
    width: result.width,
    height: result.height,
    transform: asset.transform,
    hdr,
  }
}

export function useWorkingPreview(
  preview: DisplayPreview | null,
  presented: boolean,
  frozen = false,
  retainedRasterRevision?: React.RefObject<number | undefined>,
) {
  const { begin } = useForegroundActivity(preview?.photoId, undefined, presented)
  const [loaded, setLoaded] = useState<{ frame: WorkingFrame; geometryIdentity: string } | null>(
    null,
  )
  const working = loaded?.frame ?? null
  const raster = useRef<WorkingFrame | null>(null)
  const pendingTransfers = useRef(new Set<() => void>())
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [generation, setGeneration] = useState(0)
  const prepared = useRef(false)
  const preparedIdentity = useRef('')
  const preparedFormat = useRef<DisplayPreview['format'] | undefined>(undefined)
  const preparedFrozen = useRef(frozen)
  const preparedGeometry = useRef('')
  const geometryIdentity = JSON.stringify(preview?.crop ?? null)
  useLayoutEffect(() => {
    raster.current = working?.hdr ? null : working
    const owner = working?.data.byteLength
      ? imageResourceOwners.register(() => ({
          ramBytes: working.data.byteLength,
          vramBytes: 0,
        }))
      : undefined
    // Register committed data before releasing queued or superseded state handoffs.
    for (const release of pendingTransfers.current) release()
    pendingTransfers.current.clear()
    return () => owner?.release()
  }, [working])
  useEffect(
    () => () => {
      for (const release of pendingTransfers.current) release()
      pendingTransfers.current.clear()
    },
    [],
  )
  const requiredRevision = useRef(0)
  useEffect(
    () =>
      window.irodori.onLibraryEvent((event) => {
        const replaced = event.lensChanged ?? event.geometryChanged ?? event.sourceChanged
        if (!frozen && replaced && replaced.photoId === preview?.photoId) {
          requiredRevision.current = replaced.revision
          prepared.current = false
          if (
            event.sourceChanged?.rasterOverlayOnly &&
            retainedRasterRevision?.current === replaced.revision &&
            raster.current?.preparedMasks
          )
            return
          setLoaded(null)
          setGeneration((value) => value + 1)
        }
      }),
    [preview?.photoId, frozen, retainedRasterRevision],
  )
  useEffect(() => {
    if (preparedFrozen.current !== frozen) {
      prepared.current = false
      preparedFrozen.current = frozen
    }
    if (preview && preparedFormat.current !== preview.format) prepared.current = false
    if (
      !preview ||
      !presented ||
      (prepared.current &&
        preparedGeometry.current === geometryIdentity &&
        (!preview.linear?.url ||
          preparedIdentity.current === previewWorkingIdentity(preview.linear))) ||
      (preview.settingsRevision ?? 0) < requiredRevision.current
    )
      return
    const abort = new AbortController()
    const token = crypto.randomUUID()
    let cancelled = false,
      requested = false
    let releaseActivity: (() => void) | undefined
    let releaseTransfer: (() => void) | undefined
    const timer = setTimeout(
      () => {
        void (async () => {
          releaseActivity = begin()
          try {
            const direct =
              frozen ||
              preview.format === 'hdr-working' ||
              preview.sourceSpace === 'uncropped' ||
              Boolean(preview.comparisonOf)
            if (!direct) requested = true
            const result = direct
              ? preview
              : await window.irodori.requestEditingPreview(
                  preview.photoId,
                  token,
                  preview.requestId,
                )
            if (cancelled) return
            if (
              result.photoId !== preview.photoId ||
              (!direct && result.requestId !== token) ||
              (result.settingsRevision ?? 0) < (preview.settingsRevision ?? 0) ||
              JSON.stringify(result.crop ?? null) !== geometryIdentity
            )
              throw new Error('The working preview is stale.')
            const asset = result.linear
            if (
              !asset?.url ||
              asset.byteLength !== frameByteLength(result.width, result.height) * 4 ||
              asset.byteLength > 512 * 1024 ** 2 ||
              result.width !== preview.width ||
              result.height !== preview.height
            )
              throw new Error('Invalid working preview dimensions.')
            if (asset.hdr) {
              const frame = hdrWorkingFrame(result, asset)
              if (!cancelled) {
                preparedIdentity.current = previewWorkingIdentity(asset)
                preparedFormat.current = preview.format
                preparedGeometry.current = geometryIdentity
                prepared.current = true
                setError('')
                setLoaded({
                  geometryIdentity,
                  frame,
                })
              }
              return
            }
            if (
              !Number.isFinite(asset.transform.white) ||
              asset.transform.white <= 0 ||
              !Number.isFinite(asset.transform.threshold) ||
              !Number.isFinite(asset.transform.offset)
            )
              throw new Error('Invalid working preview.')
            if (asset.transform.whiteBalance)
              validateWhiteBalanceProfile(asset.transform.whiteBalance)
            // A new Texture proof changes the overlay, not the immutable
            // linear asset. Borrow only this hook's already authenticated
            // pixels; still admit and verify every new candidate and union.
            const parent = raster.current
            let data: Float32Array<ArrayBuffer>
            if (
              parent &&
              parent.sourceSha256 === asset.sha256 &&
              parent.identity ===
                previewWorkingIdentity({ ...asset, preparedMasks: parent.preparedMasks }) &&
              parent.width === result.width &&
              parent.height === result.height &&
              parent.data.byteLength === asset.byteLength &&
              asset.preparedMasks?.parentSha256 === asset.sha256
            ) {
              data = parent.data
            } else {
              releaseTransfer = imageResourceOwners.register(() => ({
                ramBytes: asset.byteLength * 2,
                vramBytes: 0,
              })).release
              const response = await fetch(asset.url, { signal: abort.signal, cache: 'no-store' })
              if (
                !response.ok ||
                Number(response.headers.get('content-length')) !== asset.byteLength
              )
                throw new Error('Incomplete working preview.')
              const bytes = await response.arrayBuffer()
              if (bytes.byteLength !== asset.byteLength)
                throw new Error('Incomplete working preview.')
              const digest = await crypto.subtle.digest('SHA-256', bytes)
              const hash = Array.from(new Uint8Array(digest), (value) =>
                value.toString(16).padStart(2, '0'),
              ).join('')
              if (hash !== asset.sha256) throw new Error('Invalid working preview.')
              data = new Float32Array(bytes)
              validateRasterPixels(data)
            }
            if (!cancelled) {
              preparedIdentity.current = previewWorkingIdentity(asset)
              preparedFormat.current = preview.format
              preparedGeometry.current = geometryIdentity
              prepared.current = true
              setError('')
              if (releaseTransfer) pendingTransfers.current.add(releaseTransfer)
              releaseTransfer = undefined
              setLoaded({
                geometryIdentity,
                frame: {
                  identity: previewWorkingIdentity(asset),
                  sourceSha256: asset.sha256,
                  preparedMasks: asset.preparedMasks,
                  data,
                  width: result.width,
                  height: result.height,
                  transform: asset.transform,
                },
              })
            }
          } catch (error) {
            if (!cancelled && !String(error).toLowerCase().includes('cancel'))
              setError('Live adjustments could not be prepared.')
          } finally {
            releaseTransfer?.()
            releaseActivity?.()
          }
        })()
      },
      // The slow ordered proof has already coalesced the gesture. Don't
      // debounce its checked editable replacement a second time.
      preview.format === 'hdr-working' || preview.preparedMaskStack ? 0 : 100,
    )
    return () => {
      cancelled = true
      releaseActivity?.()
      clearTimeout(timer)
      abort.abort()
      if (requested) void window.irodori.releaseFullPreview(token).catch(() => undefined)
    }
  }, [preview, presented, generation, attempt, begin, geometryIdentity, frozen])
  return {
    working:
      !preview ||
      (preview.format === 'rgba8-srgb' && working?.hdr?.source.display) ||
      (preview.format === 'hdr-working' && !working?.hdr) ||
      ((preview.format === 'hdr-working' || preview.comparisonOf || frozen) &&
        working?.identity !== previewWorkingIdentity(preview.linear)) ||
      loaded?.geometryIdentity !== geometryIdentity
        ? null
        : working,
    generation,
    error,
    retry: () => {
      setError('')
      setAttempt((value) => value + 1)
    },
  }
}

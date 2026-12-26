import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  validatePatch,
  mergeEditPatch,
  type EditState,
  type EditPatch,
} from '../../../shared/edits'
import { spatialControlsKey } from '../../../shared/detail-controls'
import { neutralNoiseReduction, neutralDetailSharpening } from '../../../shared/spatial-detail'
import { useForegroundActivity } from './useForegroundActivity'
import {
  EditGestureCommits,
  type EditGestureCommitSnapshot,
  type EditGestureScope,
} from './edit-gesture-commit'
import { EditFlushes } from './edit-flush'
import type { FitEditIntent } from '../../../shared/edited-view'
import type { MaskOperation } from '../../../shared/masks'
import { confirmedMasks, snapshotPreviewEditState } from '../preview/preview-adjustments'

import {
  neutralAdjustments,
  sameAdjustments,
  snapshotAdjustments,
  type AdjustmentParameters,
} from '../../../shared/adjustments'
type AdjustmentPatch = Omit<Partial<AdjustmentParameters>, 'curves'> &
  Pick<EditPatch, 'curves' | 'noiseReduction' | 'detailSharpening'>

export function useEdits(
  photoId: string | undefined,
  enabled = true,
  writable = true,
  fitSource?: Omit<FitEditIntent, 'serial'>,
) {
  const { begin, pulse } = useForegroundActivity(photoId, undefined, enabled)
  const [state, setState] = useState<EditState | null>(null)
  const [draft, setDraft] = useState<{ patch: AdjustmentPatch; fit?: FitEditIntent } | null>(null)
  const fitSerial = useRef({ requestId: '', serial: 0 })
  const [error, setError] = useState<{ photoId: string; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const epochRef = useRef(0)
  // Returning to the same photo requires a fresh authoritative read for this enabled cycle.
  const confirmationScope = useMemo(() => ({ photoId, enabled }), [photoId, enabled])
  const [confirmedScope, setConfirmedScope] = useState<typeof confirmationScope | null>(null)
  const commits = useRef(new EditGestureCommits())
  const [gestureCommit, setGestureCommit] = useState<EditGestureCommitSnapshot | null>(null)
  const current = useRef<EditState | null>(null)
  const gesture = useRef<{
    state: EditState
    patch: AdjustmentPatch
    fromEpoch: number
    scope: EditGestureScope
    fit?: FitEditIntent
  } | null>(null)
  const busy = useRef(false)
  const pending = useRef<Promise<void>>(Promise.resolve())
  const flushes = useRef(new EditFlushes())
  const historyGuards = useRef(new Set<symbol>())
  const flushGuards = useRef(new Set<symbol>())
  const otherFlushes = useRef(new Set<() => Promise<void>>())
  const registerFlush = useCallback((flush: () => Promise<void>) => {
    otherFlushes.current.add(flush)
    return () => {
      otherFlushes.current.delete(flush)
    }
  }, [])
  const suspendHistory = useCallback(({ blockFlush = true }: { blockFlush?: boolean } = {}) => {
    const owner = Symbol('transient editing tool')
    historyGuards.current.add(owner)
    if (blockFlush) flushGuards.current.add(owner)
    return () => {
      historyGuards.current.delete(owner)
      flushGuards.current.delete(owner)
    }
  }, [])
  useEffect(() => {
    if (draft || saving) return begin()
  }, [draft, saving, begin])
  const syncGestureCommit = useCallback(() => {
    setGestureCommit(commits.current.snapshot)
  }, [])
  const advanceEpoch = useCallback(() => {
    epochRef.current++
    setEpoch(epochRef.current)
  }, [])
  const accept = useCallback(
    (next: EditState) => {
      if (current.current?.photoId === next.photoId && current.current.revision > next.revision)
        return
      commits.current.observe(next)
      syncGestureCommit()
      if (current.current?.photoId === next.photoId && current.current.revision === next.revision)
        return
      const accepted = snapshotPreviewEditState(next)
      current.current = accepted
      gesture.current = null
      setState(accepted)
      setDraft(null)
      advanceEpoch()
    },
    [advanceEpoch, syncGestureCommit],
  )
  const flushGesture = useCallback(
    async (trackCommit: boolean) => {
      const edit = gesture.current
      gesture.current = null
      if (!edit) {
        // Pointer release, capture loss and blur may flush the same pending write.
        // Keep its final draft until acceptance instead of briefly showing the base edit.
        if (!busy.current) setDraft(null)
        return pending.current
      }
      const settings = mergeEditPatch(edit.state.settings, edit.patch),
        sourceChanged = spatialControlsKey(settings) !== spatialControlsKey(edit.state.settings)
      if (sameAdjustments(edit.state.settings, settings) && !sourceChanged) {
        setDraft(null)
        return pending.current
      }
      // The Texture receipt includes global point controls. Its replacement
      // changes the source key, but not the pixels entering the raster draft.
      // A Detail gesture, by contrast, invalidates the upstream image.
      const rasterPoint =
        settings.processing === 'display-referred-v1' &&
        !edit.patch.noiseReduction &&
        !edit.patch.detailSharpening
      // These controls precede the ordered Texture stack, so changing one
      // invalidates its native result but not the live pre-point linear mip.
      const commit =
        trackCommit && (!sourceChanged || rasterPoint || edit.fit)
          ? commits.current.begin(edit.scope, edit.state, edit.fromEpoch, settings, edit.fit)
          : null
      syncGestureCommit()
      busy.current = true
      setSaving(true)
      const work = (async () => {
        try {
          const next = await window.irodori.updateEdits(
            edit.state.photoId,
            edit.patch,
            edit.state.revision,
            undefined,
            commit?.fit,
          )
          if (current.current?.photoId === next.photoId) accept(next)
          if (commit) {
            commits.current.succeeded(edit.scope, commit.id, next)
            syncGestureCommit()
          }
          if (
            commits.current.isActive(edit.scope) &&
            current.current?.photoId === edit.state.photoId
          )
            setError(null)
        } catch (error) {
          if (commit) {
            commits.current.failed(edit.scope, commit.id)
            syncGestureCommit()
          }
          if (
            commits.current.isActive(edit.scope) &&
            current.current?.photoId === edit.state.photoId
          ) {
            setError({ photoId: edit.state.photoId, message: String(error) })
            setDraft(null)
            const recovered = await window.irodori.getEdits(edit.state.photoId)
            if (
              current.current?.photoId === edit.state.photoId &&
              commits.current.isActive(edit.scope) &&
              recovered.photoId === edit.state.photoId
            )
              accept(recovered)
          }
          throw error
        } finally {
          busy.current = false
          setSaving(false)
        }
      })()
      pending.current = work.catch(() => undefined)
      flushes.current.track(edit.state.photoId, work)
      return work
    },
    [accept, syncGestureCommit],
  )
  const flush = useCallback(async () => {
    await flushGesture(true)
    for (const flushOther of otherFlushes.current) await flushOther()
  }, [flushGesture])
  const commitPatch = async (patch: EditPatch, signal?: AbortSignal, expectedRevision?: number) => {
    if (!commits.current.isActive(confirmationScope)) return
    const photo = current.current?.photoId
    if (!photo || historyGuards.current.size)
      throw new Error('Finish or cancel the crop before continuing.')
    await flush()
    if (
      !commits.current.isActive(confirmationScope) ||
      busy.current ||
      current.current?.photoId !== photo
    )
      return
    if (historyGuards.current.size) throw new Error('Finish or cancel the crop before continuing.')
    signal?.throwIfAborted()
    if (expectedRevision !== undefined && current.current.revision !== expectedRevision)
      throw new Error('The photo changed. Review the current working dimensions and try again.')
    const token = signal ? crypto.randomUUID() : undefined
    const cancel = () => {
      if (token) void window.irodori.cancelUpscaling(photo, token)
    }
    commits.current.invalidate()
    syncGestureCommit()
    busy.current = true
    setSaving(true)
    const work = window.irodori
      .updateEdits(photo, patch, current.current.revision, token)
      .then((next) => {
        if (current.current?.photoId === photo) {
          accept(next)
          setError(null)
        }
      })
      .catch((error) => {
        if (current.current?.photoId === photo) {
          setError({ photoId: photo, message: String(error) })
          setDraft(null)
          gesture.current = null
          void window.irodori
            .getEdits(photo)
            .then((next) => {
              if (current.current?.photoId === photo) accept(next)
            })
            .catch(() => undefined)
        }
        throw error
      })
      .finally(() => {
        signal?.removeEventListener('abort', cancel)
        busy.current = false
        setSaving(false)
      })
    signal?.addEventListener('abort', cancel, { once: true })
    pending.current = work.catch(() => undefined)
    flushes.current.track(photo, work)
    return work
  }
  const commitCoverageChange = async (
    write: (photoId: string, revision: number) => Promise<EditState>,
    expectedRevision?: number,
  ) => {
    if (!commits.current.isActive(confirmationScope)) return
    const photo = current.current?.photoId
    if (!photo || historyGuards.current.size)
      throw new Error('Finish or cancel the active gesture before continuing.')
    await flushGesture(true)
    if (
      !commits.current.isActive(confirmationScope) ||
      busy.current ||
      current.current?.photoId !== photo
    )
      return
    if (expectedRevision !== undefined && current.current.revision !== expectedRevision)
      throw new Error('Edits changed. Retry from the current photograph.')
    commits.current.invalidate()
    syncGestureCommit()
    busy.current = true
    setSaving(true)
    const work = write(photo, current.current.revision)
      .then((next) => {
        if (current.current?.photoId === photo) {
          accept(next)
          setError(null)
        }
      })
      .catch(async (error) => {
        if (current.current?.photoId === photo) {
          setError({ photoId: photo, message: String(error) })
          const next = await window.irodori.getEdits(photo)
          if (current.current?.photoId === photo) accept(next)
        }
        throw error
      })
      .finally(() => {
        busy.current = false
        setSaving(false)
      })
    pending.current = work.catch(() => undefined)
    flushes.current.track(photo, work)
    return work
  }
  const commitMasks = (operations: MaskOperation[], expectedRevision?: number) =>
    commitCoverageChange(
      (id, revision) => window.irodori.mutateMasks(id, revision, { operations }),
      expectedRevision,
    )
  const acceptObjectSelection = (
    proposal: import('../../../shared/object-selection').ObjectSelectionProposal,
  ) =>
    commitCoverageChange(
      (id, revision) =>
        window.irodori.acceptObjectSelection({
          proposalId: proposal.id,
          photoId: id,
          expectedRevision: revision,
        }),
      proposal.revision,
    )
  useEffect(() => {
    const tracker = commits.current
    let active = true,
      requested = 0
    tracker.enter(confirmationScope)
    if (current.current?.photoId !== photoId) current.current = null
    const refresh = () => {
      if (!photoId || !enabled) return
      const request = ++requested
      void window.irodori
        .getEdits(photoId)
        .then((next) => {
          if (!active || request !== requested) return
          if (next.photoId !== photoId)
            throw new Error('The edit response does not match this photo.')
          if (current.current?.photoId === photoId && current.current.revision > next.revision)
            return
          accept(next)
          setConfirmedScope(confirmationScope)
          setError(null)
        })
        .catch((error) => {
          if (active && request === requested) {
            tracker.invalidate()
            syncGestureCommit()
            setConfirmedScope(null)
            setError({ photoId, message: String(error) })
          }
        })
    }
    refresh()
    const unsubscribe = window.irodori.onLibraryEvent((event) => {
      const changed = event.editsChanged
      if (enabled && changed && changed.photoId === photoId) {
        tracker.observeRevision(changed.photoId, changed.revision)
        syncGestureCommit()
        setConfirmedScope(null)
        refresh()
      }
    })
    return () => {
      active = false
      unsubscribe()
      tracker.leave(confirmationScope)
      void flushGesture(false).catch(() => undefined)
    }
  }, [photoId, enabled, accept, flushGesture, confirmationScope, syncGestureCommit])
  useEffect(
    () =>
      window.irodori.onFlushEdits((scope) =>
        flushes.current.flush(
          scope,
          gesture.current?.state.photoId ?? current.current?.photoId,
          async () => {
            if (flushGuards.current.size)
              throw new Error('Finish or cancel the crop before continuing.')
            await flush()
          },
        ),
      ),
    [flush],
  )
  const cancel = () => {
    commits.current.invalidate()
    syncGestureCommit()
    gesture.current = null
    setDraft(null)
    advanceEpoch()
  }
  const change = async (patch: AdjustmentPatch) => {
    pulse()
    const photo = current.current?.photoId
    if (!photo) return
    try {
      validatePatch(patch)
      const active = gesture.current
      const changingControl = active && Object.keys(patch).some((key) => !(key in active.patch))
      if (!active || changingControl) {
        commits.current.invalidate()
        syncGestureCommit()
      }
      const intent = commits.current.intentGeneration
      if (changingControl) await flushGesture(false)
      if (busy.current) await pending.current
      if (
        current.current?.photoId !== photo ||
        !commits.current.isActive(confirmationScope, intent)
      )
        return
      gesture.current ??= {
        state: current.current,
        patch,
        fromEpoch: epochRef.current,
        scope: confirmationScope,
      }
      const priorPatch = gesture.current.patch
      gesture.current.patch = { ...priorPatch, ...patch }
      if (patch.noiseReduction)
        gesture.current.patch.noiseReduction = {
          ...priorPatch.noiseReduction,
          ...patch.noiseReduction,
        }
      if (patch.detailSharpening)
        gesture.current.patch.detailSharpening = {
          ...priorPatch.detailSharpening,
          ...patch.detailSharpening,
        }
      if (patch.curves) gesture.current.patch.curves = { ...priorPatch.curves, ...patch.curves }
      // Allocate before React schedules the canvas or the write. A returned
      // value after a reversal is a new occurrence even when the EV is equal.
      const currentPatch = gesture.current.patch
      if (fitSource && fitSerial.current.requestId !== fitSource.requestId)
        fitSerial.current = { requestId: fitSource.requestId, serial: 0 }
      gesture.current.fit =
        fitSource?.revision === current.current.revision &&
        Object.keys(currentPatch).every((key) => key === 'exposureEv' || key === 'whiteBalance')
          ? { ...fitSource, serial: ++fitSerial.current.serial }
          : undefined
      setDraft({ patch: currentPatch, fit: gesture.current.fit })
    } catch (error) {
      if (commits.current.isActive(confirmationScope) && current.current?.photoId === photo)
        setError({ photoId: photo, message: String(error) })
    }
  }
  const history = useCallback(
    async (direction: 'undo' | 'redo') => {
      commits.current.invalidate()
      syncGestureCommit()
      const photoId = current.current?.photoId
      if (!photoId) return
      try {
        await flush()
        const confirmed = current.current
        if (
          confirmed?.photoId !== photoId ||
          !(direction === 'undo' ? confirmed.canUndo : confirmed.canRedo)
        )
          return
        const next = await window.irodori[direction === 'undo' ? 'undoEdit' : 'redoEdit'](
          confirmed.photoId,
          confirmed.revision,
        )
        if (current.current?.photoId !== photoId || next.photoId !== photoId) return
        accept(next)
        setError(null)
      } catch (error) {
        if (current.current?.photoId === photoId) setError({ photoId, message: String(error) })
      }
    },
    [flush, accept, syncGestureCommit],
  )
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        !enabled ||
        !writable ||
        event.defaultPrevented ||
        historyGuards.current.size > 0 ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        (event.target as HTMLElement).closest(
          'input, textarea, select, [contenteditable], #agent-console',
        )
      )
        return
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault()
        void history(event.shiftKey ? 'redo' : 'undo')
      } else if (event.key.toLowerCase() === 'y') {
        event.preventDefault()
        void history('redo')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [history, enabled, writable])
  const visible = state?.photoId === photoId ? state : null
  const localMasks = useMemo(() => (visible ? confirmedMasks(visible) : []), [visible])
  // Global patches cannot change coverage. The complete stack has already
  // been validated by confirmedMasks; don't copy it into each controls draft.
  const authored = useMemo(
    () =>
      visible && draft
        ? mergeEditPatch({ ...visible.settings, maskStack: [] }, draft.patch)
        : visible?.settings,
    [visible, draft],
  )
  const adjustments = useMemo(
    () => ({ ...snapshotAdjustments(authored ?? neutralAdjustments), localMasks }),
    [authored, localMasks],
  )
  return {
    state: visible,
    confirmed: enabled && !!visible && confirmedScope === confirmationScope,
    gestureCommit:
      enabled &&
      gestureCommit?.scope === confirmationScope &&
      gestureCommit.commit.photoId === photoId
        ? gestureCommit.commit
        : null,
    adjustments,
    spatial: {
      noiseReduction: authored?.noiseReduction ?? neutralNoiseReduction,
      detailSharpening: authored?.detailSharpening ?? neutralDetailSharpening,
    },
    error: error && error.photoId === photoId ? error.message : '',
    dismissError: () => setError(null),
    saving,
    gesturing: !!draft,
    fitIntent: draft?.fit,
    epoch,
    change,
    commitPatch,
    commitMasks,
    acceptObjectSelection,
    commitRetouch: commitCoverageChange,
    registerFlush,
    cancel,
    flush,
    history,
    suspendHistory,
  }
}
export type EditController = ReturnType<typeof useEdits>

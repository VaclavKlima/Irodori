import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { neutralAdjustments } from '../../shared/adjustments'
import { noLensSettings } from '../../shared/lens'
import {
  activeDepth,
  defaultDepthControls,
  depthLimits,
  depthViews,
  validDepthId,
  validateDepthControls,
  validateDepthEdit,
  validateDepthPoint,
  validateDepthStroke,
  type DepthAction,
  type DepthBase,
  type DepthDraft,
  type DepthEdit,
  type DepthRender,
  type DepthReply,
  type DepthSurfaceSnapshot,
  type DepthTarget,
} from '../../shared/depth-blur'
import { canonicalDepthStroke } from '../../shared/depth-map'
import { validateNativeInspectionBounds, type PreviewContext } from '../../shared/inspection'
import type { CropAdmission } from '../../shared/crop-resources'
import type { EditState } from '../../shared/edits'
import { validateManagedImageBytes, type ManagedImageBytes } from '../../shared/resource-policy'
import type { FullPreviews } from '../full-previews'
import type { ExportSource } from '../export/types'
import { hashFile, sameSource } from '../export/files'
import type { AgentPhotoPreviews } from '../agent/photo-previews'
import { PreviewProcess } from '../preview-process'
import { runDepthJob } from './process'
import { depthAllocation } from './resources'

interface Dependencies {
  source(id: string): Promise<ExportSource>
  state(id: string): Promise<EditState>
  saved(id: string, base: DepthBase): string
  commit(
    id: string,
    revision: number,
    edit: DepthEdit,
    words: Uint8Array,
    signal: AbortSignal,
  ): Promise<EditState>
  admission(signal: AbortSignal): Promise<CropAdmission>
  frames: Pick<FullPreviews, 'requestFrozen' | 'requestFrozenSdrPixels' | 'release'>
  previews: Pick<AgentPhotoPreviews, 'contextFrozen' | 'inspectFrozen'>
  show(photoId: string, draft: DepthDraft | null): void
}
interface Held {
  state: DepthDraft
  render: DepthRender
  cursor: number
  receipts: Map<string, string>
  context: PreviewContext
  source: ExportSource
  shown: boolean
  busy: boolean
  inspections: Map<string, AbortController>
  frameToken?: string
  sourceToken?: string
  overlayToken?: string
}
interface Owner {
  photoId: string
  id: string
  owner: string
  abort: AbortController
  source?: ExportSource
  draft?: Held
}

export class DepthBlurService {
  private slot?: Owner
  private pending = new Set<Promise<unknown>>()
  constructor(
    private root: string,
    private deps: Dependencies,
  ) {}
  private track<T>(work: Promise<T>) {
    this.pending.add(work)
    return work.finally(() => this.pending.delete(work))
  }
  async close() {
    this.discard(this.slot)
    await Promise.allSettled([...this.pending])
  }
  remove(id: string) {
    if (this.slot?.photoId !== id) return Promise.resolve()
    this.discard(this.slot)
    return Promise.allSettled([...this.pending])
  }
  private discard(o?: Owner) {
    if (!o || this.slot !== o) return
    this.slot = undefined
    o.abort.abort()
    if (o.draft?.frameToken)
      void this.track(this.deps.frames.release(o.draft.frameToken)).catch(() => {})
    if (o.draft?.sourceToken)
      void this.track(this.deps.frames.release(o.draft.sourceToken)).catch(() => {})
    if (o.draft?.overlayToken)
      void this.track(this.deps.frames.release(o.draft.overlayToken)).catch(() => {})
    if (o.draft?.shown) this.deps.show(o.photoId, null)
  }
  releaseEditor(photoId: string, id: string) {
    const o = this.slot
    if (o?.owner === 'editor' && o.photoId === photoId && o.id === id) this.discard(o)
  }
  open(
    photoId: string,
    revision: number,
    owner: string,
    id = randomUUID() as string,
    external?: AbortSignal,
  ): Promise<DepthDraft> {
    if (
      !/^[a-f0-9]{64}$/.test(photoId) ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !validDepthId(id)
    )
      throw new Error('Invalid depth draft target.')
    external?.throwIfAborted()
    if (this.slot) {
      const d = this.slot.draft
      if (
        this.slot.owner === owner &&
        d?.state.photoId === photoId &&
        d.state.expectedRevision === revision
      )
        return Promise.resolve(structuredClone(d.state))
      throw new Error('Finish the active Depth Blur pass first.')
    }
    const o: Owner = { owner, id, photoId, abort: new AbortController() }
    this.slot = o
    const stop = () => this.discard(o)
    external?.addEventListener('abort', stop, { once: true })
    o.abort.signal.addEventListener('abort', () => external?.removeEventListener('abort', stop), {
      once: true,
    })
    return this.track(
      this.prepare(o, revision).catch((error) => {
        this.discard(o)
        throw error
      }),
    )
  }
  private async check(o: Owner, revision: number) {
    o.abort.signal.throwIfAborted()
    const source = o.source
    const stat = source && (await lstat(source.path).catch(() => undefined))
    if (
      (source && (!stat?.isFile() || !sameSource(stat, source.identity))) ||
      (await this.deps.state(o.photoId)).revision !== revision
    ) {
      this.discard(o)
      throw new Error('The photograph changed. Reopen Depth Blur.')
    }
    o.abort.signal.throwIfAborted()
  }
  private async prepare(o: Owner, revision: number) {
    const signal = o.abort.signal,
      source = await this.deps.source(o.photoId)
    o.source = source
    const sourceHash = source.processing.sourceSha256 ?? source.photo.sourceSha256 ?? o.photoId
    if (source.processing.revision !== revision) throw new Error('The photograph revision changed.')
    if ((await hashFile(source.path, signal)) !== sourceHash)
      throw new Error('The original photograph differs from its registered content fingerprint.')
    // exportSource has already read and verified an active saved base.
    // Keep that one immutable payload for the draft, never for the
    // pre-blur geometry request or for another revision.
    const verified = source.processing.depthBlur
    delete source.processing.depthBlur
    const context = await this.deps.previews.contextFrozen(source, signal, () =>
      this.check(o, revision),
    )
    const geometry = context.geometry!
    const { canonicalWidth: width, canonicalHeight: height } = geometry
    if (Math.max(width, height) > depthLimits.imageSide || width * height > depthLimits.imagePixels)
      throw new Error('Depth Blur supports up to 32 megapixels and 8192 pixels per side.')
    const saved = (await this.deps.state(o.photoId)).settings.depthBlur
    let render: DepthRender
    if (saved) {
      validateDepthEdit(saved)
      if (
        saved.base.sourceHash !== sourceHash ||
        saved.base.photoWidth !== width ||
        saved.base.photoHeight !== height
      )
        throw new Error('The saved map no longer matches the original photograph.')
      const base = verified?.edit.base
      const words =
        verified &&
        base?.hash === saved.base.hash &&
        base.sourceHash === sourceHash &&
        base.width === saved.base.width &&
        base.height === saved.base.height &&
        base.photoWidth === width &&
        base.photoHeight === height &&
        base.model === saved.base.model
          ? verified.words
          : this.deps.saved(o.photoId, saved.base)
      render = { edit: structuredClone(saved), words }
    } else {
      const admission = await this.deps.admission(signal)
      depthAllocation(admission, width * height * 24 + 512 * 1024 ** 2, 768 * 1024 ** 2)
      await mkdir(this.root, { recursive: true })
      const directory = await mkdtemp(join(this.root, 'generate-')),
        decoder = new PreviewProcess()
      try {
        const frame = await decoder.renderFull(source.path, directory, signal, {
          ...source.processing,
          settings: { ...noLensSettings },
          adjustments: { ...neutralAdjustments },
          retouch: undefined,
          retouchAdmission: undefined,
          crop: undefined,
          upscaling: undefined,
          noiseReduction: undefined,
          detailSharpening: undefined,
          workingOnly: false,
          prepareLinear: false,
          firstSurface: undefined,
        })
        if (frame.width !== width || frame.height !== height)
          throw new Error('Depth inference received a different canonical photo grid.')
        await decoder.close(true)
        const { base, words } = await runDepthJob(
          { kind: 'generate', path: join(directory, 'full.rgba'), width, height, sourceHash },
          signal,
        )
        render = {
          edit: { version: 1, base, strokes: [], controls: { ...defaultDepthControls } },
          words,
        }
      } finally {
        await decoder.close(true)
        await rm(directory, { recursive: true, force: true })
      }
    }
    await this.check(o, revision)
    const state: DepthDraft = {
      photoId: o.photoId,
      expectedRevision: revision,
      draftId: o.id,
      gridIdentity: context.gridIdentity,
      generation: 0,
      width: context.width,
      height: context.height,
      owner: o.owner === 'editor' ? 'editor' : 'console',
      controls: { ...render.edit.controls },
      view: 'map',
      canUndo: !!render.edit.strokes.length,
      canRedo: false,
    }
    o.draft = {
      state,
      render,
      context,
      source,
      cursor: render.edit.strokes.length,
      receipts: new Map(),
      inspections: new Map(),
      shown: false,
      busy: false,
    }
    return structuredClone(state)
  }
  act(target: DepthTarget, action: DepthAction, owner: string): Promise<DepthReply> {
    const o = this.slot,
      d = o?.draft
    if (
      !d ||
      !o ||
      d.state.draftId !== target?.draftId ||
      d.state.photoId !== target.photoId ||
      d.state.expectedRevision !== target.expectedRevision ||
      d.state.gridIdentity !== target.gridIdentity ||
      (o.owner !== owner && !(owner === 'editor' && d.shown && action.kind === 'inspect'))
    )
      throw new Error(
        'This Depth Blur draft or coordinate grid is stale or belongs to another owner.',
      )
    return this.track(this.perform(o, d, target, action, owner))
  }
  private async perform(
    o: Owner,
    d: Held,
    target: DepthTarget,
    action: DepthAction,
    owner: string,
  ): Promise<DepthReply> {
    const s = d.state,
      signal = o.abort.signal
    await this.check(o, s.expectedRevision)
    let fingerprint: string | undefined
    if (action.kind === 'draw') {
      validateDepthStroke(action.stroke, s.width, s.height)
      const { mode, size, feather, strength, sampled, points } = action.stroke
      fingerprint = createHash('sha256')
        .update(
          JSON.stringify([mode, size, feather, strength, sampled, points.map((p) => [p.x, p.y])]),
        )
        .digest('hex')
      const previous = d.receipts.get(action.stroke.id)
      if (previous) {
        if (previous !== fingerprint)
          throw new Error('This stroke ID already has a different path.')
        return { draft: structuredClone(s) }
      }
    }
    if (target.generation !== s.generation)
      throw new Error('The depth draft changed. Refresh its current generation.')
    if (action.kind === 'inspect') return this.inspect(o, d, action, owner)
    if (d.busy) throw new Error('Wait for the current depth edit to finish.')
    if (action.kind === 'cancel') {
      this.discard(o)
      return {}
    }
    d.busy = true
    try {
      const edit = d.render.edit
      let depth: number | undefined
      switch (action.kind) {
        case 'draw': {
          const stroke = canonicalDepthStroke(action.stroke, d.context.geometry!)
          if (d.receipts.size >= depthLimits.totalPoints)
            throw new Error('This depth draft has reached its request limit.')
          const strokes = [...edit.strokes.slice(0, d.cursor), stroke]
          validateDepthEdit({ ...edit, strokes })
          edit.strokes = strokes
          d.cursor = strokes.length
          d.receipts.set(stroke.id, fingerprint!)
          break
        }
        case 'undo':
          if (!d.cursor) throw new Error('There are no depth strokes to undo.')
          d.cursor--
          break
        case 'redo':
          if (d.cursor >= edit.strokes.length)
            throw new Error('There are no depth strokes to redo.')
          d.cursor++
          break
        case 'controls':
          validateDepthControls(action.controls)
          edit.controls = structuredClone(action.controls)
          break
        case 'show':
          if (!depthViews.includes(action.view)) throw new Error('Invalid depth view.')
          s.view = action.view
          d.shown = true
          break
        case 'sample':
        case 'focus': {
          validateDepthPoint(action.point, s.width, s.height)
          const { x, y } = action.point
          const result = await runDepthJob(
            {
              kind: 'sample',
              render: this.current(d),
              geometry: d.context.geometry!,
              bounds: {
                x: Math.min(s.width - 1, Math.floor(x)),
                y: Math.min(s.height - 1, Math.floor(y)),
                width: 1,
                height: 1,
              },
              width: 1,
              height: 1,
              admission: await this.deps.admission(signal),
            },
            signal,
          )
          await this.check(o, s.expectedRevision)
          depth = result.value!
          if (action.kind === 'sample') return { draft: structuredClone(s), depth }
          const width = edit.controls.near - edit.controls.far,
            far = Math.max(0, Math.min(100 - width, Math.round(depth - width / 2)))
          edit.controls = { ...edit.controls, far, near: far + width }
          break
        }
        case 'apply': {
          const current = this.current(d)
          const state = await this.deps.commit(
            o.photoId,
            s.expectedRevision,
            current.edit,
            Buffer.from(current.words, 'base64'),
            signal,
          )
          this.discard(o)
          return { photoId: o.photoId, revision: state.revision }
        }
        default:
          throw new Error('Unknown depth draft action.')
      }
      s.generation++
      s.controls = { ...edit.controls }
      s.canUndo = d.cursor > 0
      s.canRedo = d.cursor < edit.strokes.length
      if (d.shown) this.deps.show(o.photoId, structuredClone(s))
      return { draft: structuredClone(s), depth }
    } finally {
      d.busy = false
    }
  }
  private visible(target: DepthTarget) {
    const o = this.slot,
      d = o?.draft
    if (
      !o ||
      !d ||
      (!d.shown && o.owner !== 'editor') ||
      target?.photoId !== o.photoId ||
      target.draftId !== o.id ||
      target.expectedRevision !== d.state.expectedRevision ||
      target.gridIdentity !== d.state.gridIdentity ||
      !Number.isSafeInteger(target.generation) ||
      target.generation < 0 ||
      target.generation > d.state.generation
    )
      throw new Error('The visible Depth Blur draft or coordinate grid changed.')
    return { o, d }
  }
  surface(target: DepthTarget, knownBase?: string): Promise<DepthSurfaceSnapshot> {
    const { o, d } = this.visible(target)
    return this.track(
      this.check(o, target.expectedRevision).then(() => {
        // This read follows the visible draft. Edits and point inspections still require an exact generation.
        const { edit, words } = this.current(d)
        return {
          generation: d.state.generation,
          edit: structuredClone(edit),
          geometry: d.context.geometry!,
          ...(knownBase === edit.base.hash ? {} : { words }),
        }
      }),
    )
  }
  overlayPhoto(target: DepthTarget, token: string, reservation: ManagedImageBytes) {
    const { o, d } = this.visible(target)
    if (!validDepthId(token) || d.state.view !== 'overlay')
      throw new Error('The requested Depth Blur overlay photograph is stale.')
    validateManagedImageBytes(reservation)
    const previous = d.overlayToken
    d.overlayToken = token
    return this.track(
      (async () => {
        if (previous) await this.deps.frames.release(previous)
        await this.check(o, target.expectedRevision)
        const signal = o.abort.signal
        const bytes = 4 * d.state.width * d.state.height
        const admission = await this.deps.admission(signal)
        depthAllocation(
          admission,
          reservation.ramBytes + 3 * bytes,
          reservation.vramBytes + 2 * bytes,
        )
        const frame = await this.deps.frames.requestFrozenSdrPixels(
          o.photoId,
          token,
          d.source.processing,
          signal,
          reservation,
        )
        try {
          await this.check(o, target.expectedRevision)
          if (
            d.overlayToken !== token ||
            frame.width !== d.state.width ||
            frame.height !== d.state.height
          )
            throw new Error('The overlay source grid changed.')
          return frame
        } catch (error) {
          await this.deps.frames.release(token)
          throw error
        }
      })(),
    )
  }
  frame(
    target: DepthTarget,
    token: string,
    rendition: 'sdr' | 'hdr' | 'draft-source',
    reservation?: ManagedImageBytes,
  ) {
    const o = this.slot
    const d = o?.draft
    if (
      !o ||
      !d ||
      !target ||
      (!d.shown && o.owner !== 'editor') ||
      target.photoId !== o.photoId ||
      target.draftId !== o.id ||
      target.expectedRevision !== d.state.expectedRevision ||
      target.gridIdentity !== d.state.gridIdentity ||
      target.generation !== d.state.generation ||
      d.state.view !== 'photo' ||
      !validDepthId(token) ||
      (rendition !== 'sdr' && rendition !== 'hdr' && rendition !== 'draft-source')
    )
      throw new Error('The requested Depth Blur photo preview is stale.')
    const projection = rendition === 'draft-source'
    if (
      projection &&
      (o.owner !== 'editor' || d.source.processing.processing !== 'hdr-v1' || !reservation)
    )
      throw new Error('Depth Photo projection requires an active linear Editor source.')
    const slot = projection ? 'sourceToken' : 'frameToken'
    const previous = d[slot]
    d[slot] = token
    return this.track(
      (async () => {
        if (previous) await this.deps.frames.release(previous)
        await this.check(o, target.expectedRevision)
        const render = this.current(d)
        // Lens/retouch remain upstream. The transient renderer must run
        // Depth before Detail, crop, global controls and the ordered masks.
        const options = projection
          ? {
              ...d.source.processing,
              depthBlur: undefined,
              noiseReduction: undefined,
              detailSharpening: undefined,
              crop: undefined,
              upscaling: undefined,
              adjustments: neutralAdjustments,
            }
          : {
              ...d.source.processing,
              depthBlur: activeDepth(render.edit) ? render : undefined,
            }
        const preview = await this.deps.frames.requestFrozen(
          o.photoId,
          token,
          options,
          options.processing === 'hdr-v1' && rendition !== 'sdr' ? 'hdr' : 'sdr',
          reservation,
          o.abort.signal,
        )
        if (
          o.abort.signal.aborted ||
          d[slot] !== token ||
          d.state.generation !== target.generation
        ) {
          await this.deps.frames.release(token)
          throw new Error('Depth Blur photo preview was superseded.')
        }
        return preview
      })(),
    )
  }
  private current(d: Held): DepthRender {
    return {
      words: d.render.words,
      edit: { ...d.render.edit, strokes: d.render.edit.strokes.slice(0, d.cursor) },
    }
  }
  private async inspect(
    o: Owner,
    d: Held,
    action: Extract<DepthAction, { kind: 'inspect' }>,
    owner: string,
  ): Promise<DepthReply> {
    const { width: w, height: h } = d.context,
      bounds = action.bounds ?? { x: 0, y: 0, width: w, height: h },
      edge = action.maxEdge ?? 1024
    validateNativeInspectionBounds(bounds, w, h)
    if (!depthViews.includes(action.view) || !Number.isInteger(edge) || edge < 1 || edge > 2048)
      throw new Error('Invalid depth view or preview size.')
    d.inspections.get(owner)?.abort()
    const operation = new AbortController()
    d.inspections.set(owner, operation)
    const signal = AbortSignal.any([o.abort.signal, operation.signal]),
      generation = d.state.generation
    const validate = async () => {
      signal.throwIfAborted()
      await this.check(o, d.state.expectedRevision)
      if (generation !== d.state.generation) throw new Error('Depth preview was superseded.')
    }
    const scale = Math.min(1, edge / Math.max(bounds.width, bounds.height)),
      width = Math.max(1, Math.round(bounds.width * scale)),
      height = Math.max(1, Math.round(bounds.height * scale))
    const render = this.current(d)
    let data: string | undefined
    try {
      if (action.view !== 'map') {
        const source = {
          ...d.source,
          processing: {
            ...d.source.processing,
            depthBlur: action.view === 'photo' && activeDepth(render.edit) ? render : undefined,
          },
        }
        const photo = await this.deps.previews.inspectFrozen(
          source,
          {
            encoding: { format: 'png' },
            region: { units: 'pixels', gridIdentity: d.context.gridIdentity, ...bounds },
            resolutionPercent: scale * 100,
          },
          signal,
          validate,
        )
        if (photo.members[0].width !== width || photo.members[0].height !== height)
          throw new Error('The photograph and depth preview grids differ.')
        data = photo.members[0].data
      }
      if (action.view !== 'photo') {
        const result = await runDepthJob(
          {
            kind: 'map',
            render,
            geometry: d.context.geometry!,
            bounds,
            width,
            height,
            admission: await this.deps.admission(signal),
            overlay: data,
          },
          signal,
        )
        data = result.png
      }
      await validate()
      return {
        draft: structuredClone(d.state),
        image: { width, height, bounds, data: data! },
      }
    } finally {
      if (d.inspections.get(owner) === operation) d.inspections.delete(owner)
    }
  }
}

import { randomUUID } from 'node:crypto'
import { COLLECTION_CHUNK_SIZE } from '../../shared/contracts'
import type { EditorContext, EditorContextSnapshot } from '../../shared/agent'
import { retouchUuid } from '../../shared/retouch'
import { agentRetouchTools, agentTools } from './policy'

type RetouchTool = (typeof agentRetouchTools)[number]
const retouchTools: ReadonlySet<string> = new Set(agentRetouchTools)
const isRetouchTool = (operation: string): operation is RetouchTool => retouchTools.has(operation)

interface AgentRetouchDraft {
  id: string
  revision: number
  ready: boolean
  reviewedFullContext: boolean
  reviewToken?: string
}

function verifiedRetouchReview(value: unknown, ...checks: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const review = value as Record<string, unknown>
  return (
    checks.every((check) => review[check] === true) &&
    typeof review.observation === 'string' &&
    review.observation.trim().length > 0 &&
    review.observation.length <= 1000
  )
}

interface Revision {
  revision: number
  conflicted: boolean
  refreshed: boolean
}
interface FrozenRequest {
  context: EditorContextSnapshot
  requestId: string
  targets: Map<string, Revision>
  paused: boolean
  preparations: Map<string, 'export' | 'paste' | 'preset'>
  selectionProposals: Set<string>
  comparisons: Map<string, string>
  retouch?: AgentRetouchDraft
  retouchWorking: boolean
  retouchAttempted: boolean
}

/** Transport-side ownership is independent of model instructions and hook tool denial. */
export class AgentRequestGate {
  private current?: FrozenRequest
  private beginning: Promise<unknown> = Promise.resolve()
  private pending = new Set<Promise<unknown>>()
  private tasks = new Set<string>()
  private controller = new AbortController()
  get signal() {
    return this.controller.signal
  }
  private accepting = true
  private turn?: { sessionId: string; turnId: string }
  constructor(
    private capture: () => Promise<EditorContextSnapshot>,
    private revision: (id: string) => Promise<number>,
    readonly development: boolean,
    private conversation: (id: string) => Promise<void> = async () => {},
  ) {}

  begin(sessionId: unknown, turnId: unknown): Promise<EditorContext> {
    const work = this.beginning.then(() => this.beginNow(sessionId, turnId))
    this.beginning = work.catch(() => {})
    return work
  }
  private async beginNow(sessionId: unknown, turnId: unknown) {
    if (
      !this.accepting ||
      typeof sessionId !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(sessionId) ||
      typeof turnId !== 'string' ||
      turnId.length > 200
    )
      throw new Error('Invalid or stopped agent request.')
    this.end()
    await this.drain()
    this.controller = new AbortController()
    const context = await this.capture()
    if (!this.accepting) throw new Error('The conversation stopped.')
    if (context.transient.crop)
      throw new Error('Apply or cancel the crop, then submit the request again.')
    const ids = new Set([
      ...context.selectedIds,
      ...(context.activePhotoId ? [context.activePhotoId] : []),
    ])
    const targets = new Map<string, Revision>()
    for (const id of ids) {
      if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid editor context photograph.')
      targets.set(id, { revision: await this.revision(id), conflicted: false, refreshed: false })
    }
    if (!this.accepting) throw new Error('The conversation stopped.')
    await this.conversation(sessionId)
    this.turn = { sessionId, turnId }
    this.current = {
      context: structuredClone(context),
      requestId: randomUUID(),
      targets,
      paused: false,
      preparations: new Map(),
      selectionProposals: new Set(),
      comparisons: new Map(),
      retouchWorking: false,
      retouchAttempted: false,
    }
    return this.context()
  }

  context(offset = 0): EditorContext {
    const value = this.current
    if (!value || !this.accepting)
      throw new Error('No trusted prompt context. Review /hooks and submit again.')
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > value.context.selectedIds.length)
      throw new Error('Invalid selection offset.')
    const target = (photoId: string) => ({
      photoId,
      revision: value.targets.get(photoId)!.revision,
    })
    const next = offset + COLLECTION_CHUNK_SIZE
    return {
      requestId: value.requestId,
      workspace: value.context.workspace,
      active: value.context.activePhotoId ? target(value.context.activePhotoId) : null,
      selection: value.context.selectedIds.slice(offset, next).map(target),
      selectionTotal: value.context.selectedIds.length,
      offset,
      nextOffset: next < value.context.selectedIds.length ? next : null,
      transient: { ...value.context.transient },
      ...(value.context.inspection
        ? { inspection: structuredClone(value.context.inspection) }
        : {}),
      development: this.development,
    }
  }

  async run<T>(
    operation: string,
    args: Record<string, unknown>,
    execute: () => Promise<T>,
  ): Promise<T> {
    const work = this.perform(operation, args, execute)
    this.pending.add(work)
    try {
      return await work
    } finally {
      this.pending.delete(work)
    }
  }
  private async perform<T>(
    operation: string,
    args: Record<string, unknown>,
    execute: () => Promise<T>,
  ): Promise<T> {
    const request = this.current
    const comparisonCleanup = operation === 'irodori_dispose_edit_comparison'
    if (
      !this.accepting ||
      !request ||
      (request.paused && !comparisonCleanup) ||
      args.requestId !== request.requestId
    )
      throw new Error(
        'This request is stale or paused. Submit a new request; navigation cannot retarget a turn.',
      )
    if (!(agentTools as readonly string[]).includes(operation))
      throw new Error('This tool is unavailable in the photo console.')
    const presetSource = (
      args.presetRequest as
        { source?: { photoId?: unknown; referencePhotoId?: unknown } } | undefined
    )?.source
    const ids = [
      args.photoId,
      presetSource?.photoId,
      presetSource?.referencePhotoId,
      ...(Array.isArray(args.ids) ? args.ids : []),
      ...((args.pasteRequest as { photoIds?: unknown[] } | undefined)?.photoIds ?? []),
      ...((args.presetApplication as { photoIds?: unknown[] } | undefined)?.photoIds ?? []),
    ].filter((x) => x !== undefined)
    for (const id of ids) {
      if (typeof id !== 'string' || !request.targets.has(id))
        throw new Error("The photograph is outside this request's frozen targets.")
      if (comparisonCleanup) continue
      const known = request.targets.get(id)!
      const actual = await this.revision(id)
      if (actual !== known.revision) {
        if (known.refreshed) {
          request.paused = true
          throw new Error(
            'Edits changed again. Paused to preserve newer manual work; submit a new request.',
          )
        }
        known.conflicted = true
        if (operation !== 'irodori_get_edits')
          throw new Error('Revision conflict. Refresh confirmed edits and retry once.')
        known.revision = actual
        known.refreshed = true
      }
      if (args.expectedRevision !== undefined && args.expectedRevision !== known.revision)
        throw new Error('Revision conflict. Read the confirmed revision before retrying.')
    }
    const preparationId =
      args.preparationId ??
      (args.exportRequest as { preparationId?: string } | undefined)?.preparationId
    if (preparationId !== undefined && !request.preparations.has(String(preparationId)))
      throw new Error('This preparation does not belong to the current request.')
    if (preparationId !== undefined) {
      const kind = operation.includes('preset')
        ? 'preset'
        : operation.includes('paste')
          ? 'paste'
          : 'export'
      if (request.preparations.get(String(preparationId)) !== kind)
        throw new Error('This preparation belongs to a different operation.')
    }
    if (args.taskId !== undefined && !this.tasks.has(String(args.taskId)))
      throw new Error('This task does not belong to this conversation.')
    if (
      (args.comparisonId !== undefined || comparisonCleanup) &&
      request.comparisons.get(String(args.comparisonId)) !== args.photoId
    )
      throw new Error('This comparison does not belong to this request and photograph.')
    if (!this.accepting || this.current !== request)
      throw new Error('The request stopped before execution.')
    if (
      operation === 'irodori_accept_object_selection' &&
      !request.selectionProposals.has(String(args.proposalId))
    )
      throw new Error('This selection proposal does not belong to the current request.')
    const result = isRetouchTool(operation)
      ? await this.performRetouch(request, operation, args, execute)
      : await execute()
    if (result && typeof result === 'object') {
      const value = result as { id?: string; taskId?: string; photoId?: string; revision?: number }
      if (
        value.id &&
        [
          'irodori_prepare_export',
          'irodori_prepare_paste_edits',
          'irodori_prepare_preset_application',
        ].includes(operation)
      )
        request.preparations.set(
          value.id,
          operation === 'irodori_prepare_export'
            ? 'export'
            : operation === 'irodori_prepare_paste_edits'
              ? 'paste'
              : 'preset',
        )
      if (operation === 'irodori_create_object_selection' && value.id)
        request.selectionProposals.add(value.id)
      if (operation === 'irodori_prepare_edit_comparison' && value.id && value.photoId)
        request.comparisons.set(value.id, value.photoId)
      if (operation === 'irodori_dispose_edit_comparison')
        request.comparisons.delete(String(args.comparisonId))
      if (operation === 'irodori_accept_object_selection')
        request.selectionProposals.delete(String(args.proposalId))
      if (value.taskId) this.tasks.add(value.taskId)
      const checkpointMetadata = [
        'irodori_get_edit_checkpoint',
        'irodori_create_edit_checkpoint',
        'irodori_rename_edit_checkpoint',
      ].includes(operation)
      if (
        !checkpointMetadata &&
        value.photoId &&
        typeof value.revision === 'number' &&
        request.targets.has(value.photoId)
      )
        request.targets.get(value.photoId)!.revision = value.revision
    }
    return result
  }

  private async performRetouch<T>(
    request: FrozenRequest,
    operation: RetouchTool,
    args: Record<string, unknown>,
    execute: () => Promise<T>,
  ): Promise<T> {
    if (
      request.context.workspace !== 'editor' ||
      typeof args.photoId !== 'string' ||
      args.photoId !== request.context.activePhotoId ||
      typeof args.expectedRevision !== 'number' ||
      args.expectedRevision !== request.targets.get(args.photoId)?.revision
    )
      throw new Error('Retouch requires the frozen active Editor photograph and revision.')
    if (request.retouchWorking) throw new Error('Wait for the current Retouch operation to finish.')
    const draft = request.retouch
    if (operation === 'irodori_prepare_retouch') {
      if (request.context.transient.retouch)
        throw new Error('Finish or discard the manual Retouch draft and submit a new request.')
      if (request.retouchAttempted)
        throw new Error('This request already used its Retouch generation attempt.')
      for (const value of [args.target, args.protect]) {
        const source = value as { kind?: string; id?: string } | undefined
        if (source?.kind === 'object' && !request.selectionProposals.has(String(source.id)))
          throw new Error('This object selection does not belong to the current request.')
      }
    } else {
      if (!draft || args.retouchId !== draft.id || args.expectedRevision !== draft.revision)
        throw new Error('This Retouch draft does not belong to the current request and revision.')
      if (operation === 'irodori_generate_retouch') {
        if (request.retouchAttempted)
          throw new Error('This request already used its Retouch generation attempt.')
        if (!verifiedRetouchReview(args.selectionReview, 'coversTarget', 'protectsSurroundings'))
          throw new Error('Review the Retouch context and coverage guide before generating.')
        request.retouchAttempted = true
      } else if (operation !== 'irodori_discard_retouch') {
        if (!draft.ready) throw new Error('Generate a Retouch candidate before inspecting it.')
        if (operation === 'irodori_inspect_retouch') draft.reviewToken = undefined
        else if (
          !draft.reviewedFullContext ||
          !draft.reviewToken ||
          args.reviewToken !== draft.reviewToken ||
          !verifiedRetouchReview(
            args.candidateReview,
            'matchesIntent',
            'edgesBlend',
            'protectsSurroundings',
          )
        )
          throw new Error('Verify the full rendered Retouch candidate before applying it.')
      }
    }

    request.retouchWorking = true
    try {
      const result = await execute()
      const receipt = result as { id?: string; phase?: string; reviewToken?: string }
      if (operation === 'irodori_apply_retouch' || operation === 'irodori_discard_retouch') {
        request.retouch = undefined
        return result
      }
      if (!this.accepting || this.current !== request)
        throw new Error('The Retouch request ended before the result was ready.')
      if (operation === 'irodori_prepare_retouch') {
        if (typeof receipt?.id !== 'string' || !retouchUuid.test(receipt.id))
          throw new Error('Retouch did not return a valid draft.')
        request.retouch = {
          id: receipt.id,
          revision: args.expectedRevision,
          ready: false,
          reviewedFullContext: false,
        }
      } else if (draft && operation === 'irodori_generate_retouch') {
        draft.ready = receipt?.phase === 'ready'
      } else if (draft && operation === 'irodori_inspect_retouch') {
        if (typeof receipt?.reviewToken !== 'string' || !retouchUuid.test(receipt.reviewToken))
          throw new Error('Retouch did not return a valid review receipt.')
        draft.reviewedFullContext ||= args.region === undefined
        draft.reviewToken = receipt.reviewToken
      }
      return result
    } finally {
      request.retouchWorking = false
    }
  }

  end(sessionId?: unknown, turnId?: unknown) {
    if (
      sessionId !== undefined &&
      (sessionId !== this.turn?.sessionId || turnId !== this.turn?.turnId)
    )
      return
    this.current = undefined
    this.controller.abort()
  }
  stop() {
    this.accepting = false
    this.end()
  }
  async settled() {
    await this.beginning
    await this.drain()
  }
  async drain() {
    await Promise.allSettled([...this.pending])
  }
}

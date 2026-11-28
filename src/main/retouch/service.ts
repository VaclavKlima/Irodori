import { retouchSourceKind, retouchSourceRequirement } from './eligibility'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  maskBaseReference,
  maskCapabilities,
  neutralMaskColor,
  neutralMaskEdge,
  neutralMaskLight,
  type MaskBaseContent,
  type ResolvedMask,
} from '../../shared/masks'
import type { PhotoMaskContext } from '../../shared/mask-geometry'
import type { FullPreview } from '../../shared/contracts'
import type { EditState } from '../../shared/edits'
import {
  retouchLimits,
  type PreparedRetouch,
  type PrepareRetouchRequest,
  type RetouchBounds,
  type RetouchCoverageDraft,
  type RetouchColorMatchChoice,
  type RetouchGenerationResult,
  type RetouchProgress,
  type RetouchProposal,
  type RetouchPreviewVariant,
  type TextureRefinementResult,
  type RetouchRepair,
  type RetouchStatus,
  type UpdateRetouchRequest,
} from '../../shared/retouch'
import {
  validateRetouchColorMatch,
  type RetouchColorMatch,
  type RetouchRenderRepair,
} from '../../shared/retouch-render'
import type { ExportSource } from '../export/types'
import type { WorkingAssetLease } from '../working-assets'
import { prepareRetouchCrop } from './crop-process'
import type { RetouchCropResult } from './crop-contract'
import { RetouchProviderError, type CodexRetouchProvider } from './provider'
import type { RetouchAsset, RetouchAssets, NativeRetouchTexture } from './store'
import { analyzeDraftTexture } from './texture-session'
import type { TextureMasks } from './crop-contract'
import {
  validatePrepareRetouch,
  validateRetouchId,
  validateRetouchPhoto,
  validateRetouchProposal,
  validateUpdateRetouch,
} from '../../shared/retouch-validation'

interface RetouchOwner {
  assets: RetouchAssets
  edits(photoId: string): Promise<EditState>
  source(photoId: string): Promise<ExportSource>
  geometry(photoId: string, revision: number): Promise<PhotoMaskContext>
  mask(photoId: string, id: string, state: EditState): ResolvedMask
  object(photoId: string, revision: number, id: string): Promise<ResolvedMask>
  coverage(
    mask: ResolvedMask,
    context: PhotoMaskContext,
    signal: AbortSignal,
  ): Promise<MaskBaseContent>
  acquire(
    photoId: string,
    revision: number,
    token: string,
    signal: AbortSignal,
    repairs: RetouchRenderRepair[],
  ): Promise<WorkingAssetLease>
  preview(
    photoId: string,
    revision: number,
    token: string,
    repairs: RetouchRenderRepair[],
    signal: AbortSignal,
  ): Promise<FullPreview>
  release(token: string): Promise<void>
  commit(
    photoId: string,
    revision: number,
    repairs: RetouchRepair[],
    asset?: RetouchAsset,
    signal?: AbortSignal,
  ): Promise<EditState>
}

type MatchInput = Pick<
  RetouchCropResult,
  'bounds' | 'hdr' | 'context' | 'coverage' | 'target' | 'protect'
>

interface Draft {
  id: string
  request: PrepareRetouchRequest
  witness: string
  targetBase?: MaskBaseContent
  protectBase?: MaskBaseContent
  crop: RetouchCropResult
  abort: AbortController
  consoleScope?: AbortSignal
  detachConsoleScope?: () => void
  candidate?: Uint8Array
  matchInput?: MatchInput
  fittedColorMatch?: RetouchColorMatch
  nativeColorMatch?: boolean
  beforeNative?: {
    colorMatch?: RetouchColorMatch
    baseTexture?: NativeRetouchTexture
    refined?: NativeRetouchTexture
  }
  colorMatch?: RetouchColorMatch
  textureMasks?: TextureMasks
  baseTexture?: NativeRetouchTexture
  refined?: NativeRetouchTexture
  textureAbort?: AbortController
  preview?: { token: string; ready: boolean; variant: RetouchPreviewVariant }
  directory?: string
  work?: Promise<unknown>
  applying?: boolean
}

const baseContent = (mask: MaskBaseContent): MaskBaseContent => ({
  ...maskBaseReference(mask),
  pngBase64: mask.pngBase64,
})
const base64 = (bytes: Uint8Array) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
const bitmap = (bytes: Uint8Array) => 'data:image/png;base64,' + base64(bytes)
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const witness = (source: ExportSource) =>
  JSON.stringify([
    source.photo.id,
    source.identity,
    source.processing.revision,
    source.processing.processing,
    source.processing.crop,
    source.processing.settings,
    source.processing.metadata,
  ])
const placement = ({ crop: { bounds, hdr, providerSide }, colorMatch }: Draft) => ({
  bounds,
  ...(hdr ? { hdr } : {}),
  ...(providerSide < bounds.size ? { providerSide } : {}),
  ...(colorMatch ? { colorMatch } : {}),
})
const kindFor = (source: ExportSource) => retouchSourceKind(source.path, source.processing)
const cancelled = () =>
  new Error('The Retouch draft was cancelled or superseded. Prepare it again.')
const noReliableColorMatch = 'No reliable color correction was found in the surrounding pixels.'

async function fitColorMatch(
  input: MatchInput,
  candidate: Uint8Array,
  signal: AbortSignal,
  probes?: RetouchCropResult['probes'],
) {
  const { colorMatch } = await prepareRetouchCrop(
    {
      kind: 'color-match',
      probes,
      contextPng: base64(input.context),
      candidatePng: base64(candidate),
      coverage: base64(input.coverage),
      target: base64(input.target),
      protect: base64(input.protect),
      nativeSide: input.bounds.size,
      hdr: input.hdr,
    },
    signal,
  )
  if (colorMatch) validateRetouchColorMatch(colorMatch, input.hdr)
  return colorMatch ?? undefined
}

export class RetouchService {
  private activePhoto: string | null = null
  private draft?: Draft
  private proposal?: RetouchProposal
  private preparation?: {
    photoId: string
    abort: AbortController
    work: Promise<PreparedRetouch>
    consoleScope?: AbortSignal
  }
  private consoleGenerations = new WeakSet<AbortSignal>()
  private job?: { draft: Draft; abort: AbortController; work: Promise<RetouchGenerationResult> }
  private preference = Promise.resolve()
  private enabled = false
  private closed = false
  private removing = new Set<string>()

  constructor(
    private root: string,
    private owner: RetouchOwner,
    private provider: Pick<CodexRetouchProvider, 'generate'> &
      Partial<Pick<CodexRetouchProvider, 'refine'>>,
    private qualified: boolean,
    private progress: (event: RetouchProgress) => void,
    private announce: (event: RetouchProposal) => void,
  ) {}

  async open() {
    this.enabled = await readFile(join(this.root, 'enabled'), 'utf8').then(
      (value) => this.qualified && value === '1',
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return false
      },
    )
    await rm(join(this.root, 'drafts'), { recursive: true, force: true })
  }

  setEnabled(enabled: boolean): Promise<void> {
    if (typeof enabled !== 'boolean' || this.closed || (enabled && !this.qualified))
      return Promise.reject(new Error('Retouch generation is unavailable on this device.'))
    this.enabled = enabled
    if (!enabled) {
      this.job?.abort.abort(cancelled())
      this.draft?.textureAbort?.abort(cancelled())
      if (this.preparation?.consoleScope) this.preparation.abort.abort(cancelled())
      if (this.draft?.consoleScope) void this.releaseDraft(this.draft).catch(() => undefined)
    }
    const work = this.preference.then(async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      const file = join(this.root, randomUUID())
      try {
        await writeFile(file, enabled ? '1' : '0', { flag: 'wx', mode: 0o600 })
        await rename(file, join(this.root, 'enabled'))
      } finally {
        await rm(file, { force: true })
      }
    })
    this.preference = work.catch(() => undefined)
    return work
  }

  async status(photoId: string, revision: number): Promise<RetouchStatus> {
    validateRetouchPhoto(photoId, revision)
    const source = await this.owner.source(photoId)
    if (source.processing.revision !== revision) throw new Error('Retouch revision changed.')
    const kind = kindFor(source)
    const available = !!kind && this.qualified
    return {
      available,
      textureAvailable:
        available &&
        kind === 'sdr-raster' &&
        process.platform === 'linux' &&
        !!this.provider.refine,
      source: kind,
      enabled: this.enabled,
      reason: !kind
        ? retouchSourceRequirement
        : !this.qualified
          ? 'Retouch generation is unavailable in this build.'
          : undefined,
      proposal:
        this.proposal?.photoId === photoId && this.proposal.expectedRevision === revision
          ? structuredClone(this.proposal)
          : undefined,
    }
  }

  setPhoto(photoId: string | null) {
    if (photoId !== null) validateRetouchPhoto(photoId, 0)
    if (this.activePhoto === photoId) return
    const previous = this.activePhoto
    this.activePhoto = photoId
    if (previous) this.invalidate(previous)
  }

  async propose(proposal: RetouchProposal, signal: AbortSignal) {
    validateRetouchProposal(proposal)
    const source = await this.owner.source(proposal.photoId)
    signal.throwIfAborted()
    this.assertActive(proposal.photoId)
    if (
      !this.enabled ||
      !kindFor(source) ||
      source.processing.revision !== proposal.expectedRevision
    )
      throw new Error(
        'Enable the Retouch prototype and use a supported source at its current revision.',
      )
    const { geometry } = await this.owner.geometry(proposal.photoId, proposal.expectedRevision)
    const area = proposal.target.source
    if (
      area?.kind !== 'rectangle' ||
      Math.max(area.width * geometry.canonicalWidth, area.height * geometry.canonicalHeight) >
        Math.min(retouchLimits.nativeContextSide, geometry.canonicalWidth, geometry.canonicalHeight)
    )
      throw new Error('Propose a smaller area within the 3,072-pixel native square.')
    await this.check(proposal.photoId, witness(source), signal)
    this.proposal = structuredClone(proposal)
    this.announce(this.proposal)
    return { proposed: true, photoId: proposal.photoId, revision: proposal.expectedRevision }
  }

  prepare(request: PrepareRetouchRequest): Promise<PreparedRetouch> {
    return this.startPreparation(request)
  }

  async prepareForConsole(
    request: PrepareRetouchRequest,
    scope: AbortSignal,
    lifetime?: AbortSignal,
  ) {
    const result = await this.startPreparation(request, scope, lifetime)
    if (lifetime?.aborted) {
      if (this.draft?.id === result.id) await this.releaseDraft(this.draft)
      lifetime.throwIfAborted()
    }
    return result
  }

  private startPreparation(
    request: PrepareRetouchRequest,
    consoleScope?: AbortSignal,
    lifetime?: AbortSignal,
  ) {
    validatePrepareRetouch(request)
    consoleScope?.throwIfAborted()
    lifetime?.throwIfAborted()
    this.assertActive(request.photoId)
    if (
      (this.preparation && this.preparation.consoleScope !== consoleScope) ||
      (this.draft && this.draft.consoleScope !== consoleScope)
    )
      throw new Error('Finish or discard the other Retouch draft first.')
    if (consoleScope) {
      if (request.repairId !== undefined || request.reuseCandidateId !== undefined)
        throw new Error('Console Retouch prepares a new repair.')
      if (this.consoleGenerations.has(consoleScope))
        throw new Error('This Console request has already used its Retouch generation.')
    }
    if (this.job || this.draft?.work || this.draft?.applying)
      throw new Error('Finish or cancel the current Retouch operation first.')
    const previous = this.preparation
    previous?.abort.abort(cancelled())
    const abort = new AbortController()
    const signal = consoleScope
      ? AbortSignal.any(
          lifetime ? [abort.signal, consoleScope, lifetime] : [abort.signal, consoleScope],
        )
      : abort.signal
    const work = (async () => {
      await previous?.work.catch(() => undefined)
      return this.prepareDraft(structuredClone(request), signal, consoleScope)
    })()
    const preparation = { photoId: request.photoId, abort, work, consoleScope }
    this.preparation = preparation
    return work.finally(() => {
      if (this.preparation === preparation) this.preparation = undefined
    })
  }

  private async prepareDraft(
    request: PrepareRetouchRequest,
    signal: AbortSignal,
    consoleScope?: AbortSignal,
  ): Promise<PreparedRetouch> {
    const { photoId, expectedRevision: revision } = request
    signal.throwIfAborted()
    const [source, state, geometry] = await Promise.all([
      this.owner.source(photoId),
      this.owner.edits(photoId),
      this.owner.geometry(photoId, revision),
    ])
    const kind = kindFor(source)
    if (!kind) throw new Error(retouchSourceRequirement)
    if (state.revision !== revision || source.processing.revision !== revision)
      throw new Error('The Retouch revision changed. Prepare the draft again.')
    const snapshot = witness(source)
    const repairs = state.settings.retouch ?? []
    const repair = repairs.find((item) => item.id === request.repairId)
    if (request.repairId && !repair) throw new Error('The saved repair is unavailable.')
    if (!repair && (!this.enabled || repairs.length >= retouchLimits.repairs))
      throw new Error(
        this.enabled
          ? 'This photograph has reached its Retouch repair limit.'
          : 'Enable the Retouch prototype first.',
      )
    if (!this.enabled && request.regenerate)
      throw new Error('Enable Retouch to generate new pixels.')
    const saved = repair ? this.owner.assets.read(photoId, repair) : undefined
    const prior = request.reuseCandidateId ? this.lookup(request.reuseCandidateId) : undefined
    if (prior && (prior.witness !== snapshot || prior.request.repairId !== request.repairId))
      throw new Error('The Retouch inputs no longer match this draft.')
    const grid = {
      width: geometry.geometry.canonicalWidth,
      height: geometry.geometry.canonicalHeight,
    }
    const resolve = async (
      draft: RetouchCoverageDraft,
      old: RetouchCoverageDraft | undefined,
      previous?: MaskBaseContent,
      savedPixels?: Uint8Array,
    ) => {
      signal.throwIfAborted()
      if (prior && JSON.stringify(draft.source) === JSON.stringify(old?.source)) return previous
      const input = draft.source
      if (input?.kind === 'mask' || input?.kind === 'object') {
        const mask =
          input.kind === 'mask'
            ? this.owner.mask(photoId, input.id, state)
            : await this.owner.object(photoId, revision, input.id)
        const coverage =
          mask.preparedCoverage ??
          (await this.owner.coverage({ ...mask, enabled: true }, geometry, signal))
        return baseContent(coverage)
      }
      if ((!input && !savedPixels?.some(Boolean)) || (input && input.kind !== 'rectangle')) return
      const base = await prepareRetouchCrop(
        {
          ...grid,
          kind: 'base',
          input: input ?? {
            kind: 'saved',
            bounds: repair!.bounds,
            pixelsBase64: Buffer.from(savedPixels!).toString('base64'),
          },
        },
        signal,
      )
      if (base.byteLength > maskCapabilities.maxBaseEncodedBytes)
        throw new Error('The Retouch selection exceeds the native coverage limit.')
      return {
        version: 1 as const,
        ...grid,
        hash: hash(base),
        pngBase64: Buffer.from(base).toString('base64'),
      }
    }
    const targetBase = await resolve(
      request.target,
      prior?.request.target,
      prior?.targetBase,
      saved?.target,
    )
    const protectBase = await resolve(
      request.protect,
      prior?.request.protect,
      prior?.protectBase,
      saved?.protect,
    )
    const rasterize = async (input: RetouchCoverageDraft, base?: MaskBaseContent) => {
      if (!base && !input.strokes.length) return
      const mask: ResolvedMask = {
        id: randomUUID(),
        name: 'Retouch coverage',
        enabled: true,
        inverted: false,
        head: null,
        base,
        strokes: input.strokes,
        edge: neutralMaskEdge,
        light: neutralMaskLight,
        color: neutralMaskColor,
      }
      const unfeathered = await this.owner.coverage(mask, geometry, signal)
      const final =
        input.featherPx === 0
          ? unfeathered
          : await this.owner.coverage(
              {
                ...mask,
                base: baseContent(unfeathered),
                strokes: [],
                edge: { featherPx: input.featherPx, shiftPx: 0 },
              },
              geometry,
              signal,
            )
      return { unfeathered: unfeathered.pngBase64, final: final.pngBase64 }
    }
    const target = await rasterize(request.target, targetBase)
    if (!target) throw new Error('Paint or select an area to retouch.')
    const protect = await rasterize(request.protect, protectBase)
    const id = randomUUID()
    const previousInstruction = prior?.candidate ? prior.request : repair
    const previousGuides = (prior?.candidate ? prior.request.alignmentGuides : undefined) ?? []
    const alignmentGuides = request.alignmentGuides ?? []
    const matchingInstruction =
      previousInstruction?.mode === request.mode &&
      previousInstruction.prompt.trim() === request.prompt.trim() &&
      alignmentGuides.length === previousGuides.length &&
      alignmentGuides.every(({ from, to }, index) => {
        const previous = previousGuides[index]
        return (
          from.x === previous.from.x &&
          from.y === previous.from.y &&
          to.x === previous.to.x &&
          to.y === previous.to.y
        )
      })
    const retainedCandidate =
      request.regenerate || !matchingInstruction ? undefined : (prior?.candidate ?? saved?.patch)
    const contextRepairs = await this.owner.assets.render(
      photoId,
      repair ? repairs.slice(0, repairs.indexOf(repair)) : repairs,
    )
    const lease = await this.owner.acquire(photoId, revision, id, signal, contextRepairs)
    let crop: RetouchCropResult
    try {
      const asset = lease.asset
      const hdrGeometry = asset.maskGeometry ?? asset.hdr?.maskGeometry
      const retainedMapping = prior?.candidate ? prior.crop.hdr : repair?.hdr
      if (kind === 'sony-raw-hdr') {
        if (
          !asset.hdr ||
          !hdrGeometry ||
          hdrGeometry.crop ||
          hdrGeometry.canonicalWidth !== grid.width ||
          hdrGeometry.canonicalHeight !== grid.height ||
          (retainedCandidate && !retainedMapping)
        )
          throw new Error('The Retouch scene-linear RAW crop geometry or mapping changed.')
      } else if (asset.hdr || asset.width !== grid.width || asset.height !== grid.height)
        throw new Error('The Retouch native crop geometry changed.')
      crop = await prepareRetouchCrop(
        {
          ...grid,
          kind: 'crop',
          sourcePath: asset.path,
          ...(kind === 'sony-raw-hdr'
            ? {
                hdrSource: {
                  geometry: hdrGeometry!,
                  mapping: retainedCandidate ? retainedMapping : undefined,
                },
              }
            : {}),
          target: target.final,
          targetUnfeathered: target.unfeathered,
          protect: protect?.final,
          protectUnfeathered: protect?.unfeathered,
          alignmentGuides: request.alignmentGuides,
          bounds: request.regenerate
            ? undefined
            : prior?.candidate
              ? prior.crop.bounds
              : repair?.bounds,
        },
        signal,
      )
    } finally {
      lease.release()
    }
    await this.check(photoId, snapshot, signal)
    const previous = this.draft
    const retainedDraft =
      prior?.candidate && prior.candidate === retainedCandidate ? prior : undefined
    const matchInput = retainedDraft?.matchInput ? crop : undefined
    let colorMatch = retainedCandidate
      ? retainedDraft
        ? retainedDraft.colorMatch
        : repair?.colorMatch
      : undefined
    let nativeColorMatch = false
    let previousColorMatch = retainedDraft?.beforeNative?.colorMatch
    let fittedColorMatch = retainedDraft?.fittedColorMatch
    if (
      matchInput &&
      retainedDraft &&
      retainedCandidate &&
      (Buffer.compare(crop.coverage, retainedDraft.crop.coverage) !== 0 ||
        Buffer.compare(crop.target, retainedDraft.crop.target) !== 0 ||
        Buffer.compare(crop.protect, retainedDraft.crop.protect) !== 0)
    ) {
      const standardEnabled = retainedDraft.nativeColorMatch ? !!previousColorMatch : !!colorMatch
      fittedColorMatch = standardEnabled
        ? await fitColorMatch(crop, retainedCandidate, signal)
        : undefined
      if (retainedDraft.nativeColorMatch) previousColorMatch = fittedColorMatch
      else colorMatch = fittedColorMatch
      await this.check(photoId, snapshot, signal)
    }
    if (retainedDraft?.nativeColorMatch && retainedCandidate) {
      const refreshed = await fitColorMatch(crop, retainedCandidate, signal, crop.probes)
      nativeColorMatch = !!refreshed
      colorMatch = refreshed ?? previousColorMatch
      await this.check(photoId, snapshot, signal)
    }
    signal.throwIfAborted()
    const draft: Draft = {
      id,
      request,
      witness: snapshot,
      targetBase,
      protectBase,
      crop,
      textureMasks:
        kind === 'sdr-raster' && !consoleScope
          ? {
              target: [...new Set([target.final, target.unfeathered])],
              protect: protect ? [...new Set([protect.final, protect.unfeathered])] : [],
            }
          : undefined,
      baseTexture:
        saved &&
        retainedCandidate &&
        !prior &&
        !request.target.source &&
        !request.protect.source &&
        !request.target.strokes.length &&
        !request.protect.strokes.length &&
        request.target.featherPx === repair?.targetFeatherPx &&
        request.protect.featherPx === repair?.protectFeatherPx
          ? saved.texture
          : undefined,
      candidate: retainedCandidate,
      matchInput,
      fittedColorMatch,
      nativeColorMatch,
      beforeNative: nativeColorMatch ? { colorMatch: previousColorMatch } : undefined,
      colorMatch,
      abort: new AbortController(),
      consoleScope,
    }
    if (consoleScope) {
      const expire = () => void this.releaseDraft(draft).catch(() => undefined)
      consoleScope.addEventListener('abort', expire, { once: true })
      draft.detachConsoleScope = () => consoleScope.removeEventListener('abort', expire)
    }
    this.draft = draft
    if (this.proposal?.photoId === photoId) this.proposal = undefined
    void this.drop(previous).catch(() => undefined)
    return {
      id,
      bounds: crop.bounds,
      providerSide: crop.providerSide,
      contextPng: bitmap(crop.context),
      guidePng: bitmap(crop.guide),
      targetPng: bitmap(crop.targetOverlay),
      protectPng: bitmap(crop.protectOverlay),
      hasCandidate: !!retainedCandidate,
      canColorMatch: !!matchInput,
      canNativeColorMatch: crop.probes.length > 0,
      colorMatched: !!colorMatch,
      nativeColorMatched: draft.nativeColorMatch,
      targetFeatherPx: request.target.featherPx,
      protectFeatherPx: request.protect.featherPx,
    }
  }

  async generate(id: string) {
    return this.generateDraft(this.lookup(id))
  }

  async generateForConsole(
    id: string,
    selectionVerified: boolean,
    scope: AbortSignal,
    lifetime?: AbortSignal,
  ) {
    if (selectionVerified !== true)
      throw new Error('Review the coverage and surrounding context before generating Retouch.')
    const draft = this.lookup(id, scope)
    return this.withConsoleLifetime(draft, lifetime, () => this.generateDraft(draft))
  }

  private async generateDraft(draft: Draft) {
    if (!this.enabled || !this.qualified) throw new Error('Enable the Retouch prototype first.')
    if (this.job || this.preparation || draft.work || draft.applying)
      throw new Error('Finish or cancel the current Retouch operation first.')
    const prompt = draft.request.prompt.trim()
    if (draft.request.mode === 'fill' && !prompt) throw new Error('Enter an instruction for Fill.')
    const instruction =
      draft.request.mode === 'fill'
        ? prompt
        : prompt || 'Remove the marked object and reconstruct the surrounding scene naturally.'
    if (draft.consoleScope) {
      if (this.consoleGenerations.has(draft.consoleScope))
        throw new Error('This Console request has already used its Retouch generation.')
      this.consoleGenerations.add(draft.consoleScope)
    }
    draft.refined = undefined
    const abort = new AbortController()
    const work = this.runGeneration(draft, instruction, abort.signal)
    const job = { draft, abort, work }
    this.job = job
    try {
      return await work
    } finally {
      if (this.job === job) this.job = undefined
    }
  }

  private async runGeneration(
    draft: Draft,
    instruction: string,
    jobSignal: AbortSignal,
  ): Promise<RetouchGenerationResult> {
    const signal = AbortSignal.any([jobSignal, draft.abort.signal])
    const id = draft.id
    try {
      await this.dropPreview(draft)
      await this.check(draft.request.photoId, draft.witness, signal)
      const result = await this.provider.generate(
        {
          context: draft.crop.context,
          guide: draft.crop.guide,
          side: draft.crop.providerSide,
          instruction,
          alignmentGuides: Boolean(draft.request.alignmentGuides?.length),
        },
        signal,
        (phase) => {
          if (!signal.aborted) this.progress({ id, phase })
        },
      )
      await this.check(draft.request.photoId, draft.witness, signal)
      if (
        !(result.png instanceof Uint8Array) ||
        result.png.byteLength > retouchLimits.candidateBytes ||
        result.png.byteLength === 0 ||
        hash(result.png) !== result.sha256
      )
        throw new Error('The Retouch candidate changed during validation.')
      const { bounds, hdr, context, coverage, target, protect } = draft.crop
      const matchInput = { bounds, hdr, context, coverage, target, protect }
      let colorMatch: RetouchColorMatch | undefined
      let message: string | undefined
      this.progress({ id, phase: 'matching' })
      try {
        colorMatch = await fitColorMatch(matchInput, result.png, signal)
        if (!colorMatch) message = noReliableColorMatch
      } catch {
        signal.throwIfAborted()
        message = 'Color matching failed. Use Match surrounding color to retry.'
      }
      await this.check(draft.request.photoId, draft.witness, signal)
      await this.dropPreview(draft)
      signal.throwIfAborted()
      draft.baseTexture = undefined
      draft.candidate = result.png
      draft.matchInput = matchInput
      draft.fittedColorMatch = colorMatch
      draft.nativeColorMatch = false
      draft.beforeNative = undefined
      draft.colorMatch = colorMatch
      return { phase: 'ready', colorMatched: !!colorMatch, message }
    } catch (error) {
      if (signal.aborted) return { phase: 'cancelled' }
      return {
        phase: 'failed',
        message: error instanceof Error ? error.message : 'Retouch generation failed.',
        code: error instanceof RetouchProviderError ? error.code : 'failed',
      }
    }
  }

  async refineTexture(id: string): Promise<TextureRefinementResult> {
    const draft = this.lookup(id)
    if (
      !this.enabled ||
      !this.qualified ||
      process.platform !== 'linux' ||
      !this.provider.refine ||
      !draft.textureMasks ||
      !draft.candidate ||
      !draft.matchInput ||
      draft.crop.hdr
    )
      throw new Error('Generate an opaque SDR fill before refining its texture.')
    if (this.job || this.preparation || draft.work || draft.applying)
      throw new Error('Finish the current Retouch operation first.')
    const abort = new AbortController()
    const signal = AbortSignal.any([draft.abort.signal, abort.signal])
    draft.textureAbort = abort
    const { photoId, expectedRevision: revision, repairId } = draft.request
    const check = () => this.check(photoId, draft.witness, signal)
    const run = async () => {
      await check()
      await this.dropPreview(draft)
      draft.refined = undefined
      const repairs = (await this.owner.edits(photoId)).settings.retouch ?? []
      const previous = await this.owner.assets.render(
        photoId,
        repairId
          ? repairs.slice(
              0,
              repairs.findIndex((r) => r.id === repairId),
            )
          : repairs,
      )
      const root = join(this.root, 'drafts')
      await mkdir(root, { recursive: true, mode: 0o700 })
      const directory = await mkdtemp(join(root, 'analysis-'))
      try {
        const { result, texture } = await analyzeDraftTexture({
          directory,
          prompt: draft.request.prompt,
          previous,
          assets: this.owner.assets,
          bounds: draft.crop.bounds,
          masks: draft.textureMasks!,
          pixels: this.pixels(draft, 'fill'),
          placement: placement(draft),
          acquire: (repairs, activeSignal) =>
            this.owner.acquire(photoId, revision, randomUUID(), activeSignal, repairs),
          analyze: (session) => this.provider.refine!(session, signal),
          check,
          signal,
        })
        signal.throwIfAborted()
        draft.refined = texture
        return result
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
    const work = run()
    draft.work = work
    try {
      return await work
    } finally {
      if (draft.work === work) draft.work = undefined
      draft.textureAbort = undefined
    }
  }

  async discardTexture(id: string) {
    const draft = this.lookup(id)
    if (this.job || this.preparation || draft.work || draft.applying)
      throw new Error('Finish the current Retouch operation first.')
    draft.refined = undefined
    await this.dropPreview(draft)
  }

  async setColorMatch(id: string, enabled: RetouchColorMatchChoice) {
    const draft = this.lookup(id)
    if (typeof enabled !== 'boolean' && enabled !== 'native' && enabled !== 'previous')
      throw new Error('Invalid Retouch color-match request.')
    if (!draft.candidate || (!draft.matchInput && typeof enabled === 'boolean'))
      throw new Error('Generate a new Retouch candidate to match its surroundings.')
    if (this.job || this.preparation || draft.work || draft.applying)
      throw new Error('Finish or cancel the current Retouch operation first.')
    const current = draft.nativeColorMatch ? 'native' : !!draft.colorMatch
    if (enabled !== current && (enabled !== 'previous' || draft.nativeColorMatch)) {
      const work = this.updateColorMatch(draft, enabled)
      draft.work = work
      try {
        await work
      } finally {
        if (draft.work === work) draft.work = undefined
      }
    }
    return { colorMatched: !!draft.colorMatch, nativeColorMatched: !!draft.nativeColorMatch }
  }

  private async updateColorMatch(draft: Draft, enabled: RetouchColorMatchChoice) {
    const signal = draft.abort.signal
    const { photoId } = draft.request
    await this.check(photoId, draft.witness, signal)
    const restore = enabled === 'previous' ? draft.beforeNative : undefined
    let colorMatch = restore?.colorMatch
    if (enabled === 'native')
      colorMatch = await fitColorMatch(draft.crop, draft.candidate!, signal, draft.crop.probes)
    if (enabled === true)
      colorMatch =
        draft.fittedColorMatch ?? (await fitColorMatch(draft.matchInput!, draft.candidate!, signal))
    if (enabled === 'native' && !colorMatch)
      throw new Error(
        'No reliable native seam correction was found. The previous preview is still active.',
      )
    if (enabled === true && !colorMatch) throw new Error(noReliableColorMatch)
    await this.check(photoId, draft.witness, signal)
    await this.dropPreview(draft)
    signal.throwIfAborted()
    if (colorMatch && enabled === true) draft.fittedColorMatch = colorMatch
    draft.beforeNative =
      enabled === 'native'
        ? { colorMatch: draft.colorMatch, baseTexture: draft.baseTexture, refined: draft.refined }
        : undefined
    draft.nativeColorMatch = enabled === 'native'
    draft.colorMatch = colorMatch
    draft.refined = restore?.refined
    draft.baseTexture = restore?.baseTexture
  }

  async preview(
    id: string,
    token: string,
    variant: RetouchPreviewVariant = 'fill',
  ): Promise<FullPreview> {
    const draft = this.lookup(id)
    const { photoId, expectedRevision: revision } = draft.request
    return this.reviewDraft(
      draft,
      token,
      async (repairs, signal) => {
        const frame = await this.owner.preview(photoId, revision, token, repairs, signal)
        if (
          frame.requestId !== token ||
          frame.photoId !== photoId ||
          frame.settingsRevision !== revision
        )
          throw new Error('The Retouch preview does not match this revision.')
        return frame
      },
      variant,
    )
  }

  async reviewForConsole<T>(
    id: string,
    scope: AbortSignal,
    inspect: (
      repairs: RetouchRenderRepair[],
      bounds: RetouchBounds,
      signal: AbortSignal,
    ) => Promise<T>,
    lifetime?: AbortSignal,
  ) {
    const draft = this.lookup(id, scope)
    const reviewToken = randomUUID()
    const inspection = await this.withConsoleLifetime(draft, lifetime, () =>
      this.reviewDraft(draft, reviewToken, (repairs, signal) =>
        inspect(repairs, draft.crop.bounds, signal),
      ),
    )
    return { reviewToken, colorMatched: !!draft.colorMatch, inspection }
  }

  private async reviewDraft<T>(
    draft: Draft,
    token: string,
    inspect: (repairs: RetouchRenderRepair[], signal: AbortSignal) => Promise<T>,
    variant: RetouchPreviewVariant = 'fill',
  ) {
    validateRetouchId(token)
    if (
      !['original', 'fill', 'refined'].includes(variant) ||
      (variant === 'refined' && !draft.refined)
    )
      throw new Error('This Retouch preview variant is unavailable.')
    if (!draft.candidate || this.job || this.preparation || draft.work || draft.applying)
      throw new Error('Generate or open a Retouch candidate before reviewing it.')
    const work = this.inspectDraft(draft, token, inspect, variant)
    draft.work = work
    try {
      return await work
    } finally {
      if (draft.work === work) draft.work = undefined
    }
  }

  private async inspectDraft<T>(
    draft: Draft,
    token: string,
    inspect: (repairs: RetouchRenderRepair[], signal: AbortSignal) => Promise<T>,
    variant: RetouchPreviewVariant,
  ) {
    const { photoId, repairId } = draft.request
    const signal = draft.abort.signal
    await this.check(photoId, draft.witness, signal)
    await this.dropPreview(draft)
    const repairs = (await this.owner.edits(photoId)).settings.retouch ?? []
    const active = await this.owner.assets.render(
      photoId,
      variant === 'original' && repairId
        ? repairs.slice(
            0,
            repairs.findIndex((r) => r.id === repairId),
          )
        : repairs.filter((repair) => repair.id !== repairId),
    )
    const parent = join(this.root, 'drafts')
    await mkdir(parent, { recursive: true, mode: 0o700 })
    const directory = await mkdtemp(join(parent, 'candidate-'))
    draft.directory = directory
    draft.preview = { token, ready: false, variant }
    try {
      if (variant !== 'original') {
        const candidate = await this.owner.assets.stage(
          directory,
          this.pixels(draft, variant),
          placement(draft),
        )
        const index = repairId
          ? repairs
              .slice(
                0,
                repairs.findIndex((repair) => repair.id === repairId),
              )
              .filter((repair) => repair.enabled).length
          : active.length
        active.splice(index, 0, candidate)
      }
      const result = await inspect(active, signal)
      await this.check(photoId, draft.witness, signal)
      draft.preview.ready = true
      return result
    } catch (error) {
      await this.dropPreview(draft)
      throw error
    }
  }

  async apply(id: string, token: string) {
    return this.applyDraft(this.lookup(id), token)
  }

  async applyForConsole(
    id: string,
    reviewToken: string,
    verified: boolean,
    scope: AbortSignal,
    lifetime?: AbortSignal,
  ) {
    if (verified !== true)
      throw new Error('Verify the candidate against the requested repair and its border first.')
    const draft = this.lookup(id, scope)
    const result = await this.withConsoleLifetime(draft, lifetime, () =>
      this.applyDraft(draft, reviewToken),
    )
    await this.releaseDraft(draft).catch(() => undefined)
    return result
  }

  private async applyDraft(draft: Draft, token: string) {
    validateRetouchId(token)
    if (
      this.preparation ||
      this.job ||
      draft.applying ||
      draft.work ||
      !draft.candidate ||
      !draft.preview?.ready ||
      draft.preview.variant === 'original' ||
      (draft.preview.variant === 'refined' && !draft.refined) ||
      draft.preview.token !== token
    )
      throw new Error('Review the matching Retouch preview before applying.')
    draft.applying = true
    const work = this.commitDraft(draft)
    draft.work = work
    try {
      return await work
    } finally {
      draft.applying = false
      if (draft.work === work) draft.work = undefined
    }
  }

  private async commitDraft(draft: Draft) {
    const {
      photoId,
      expectedRevision: revision,
      repairId,
      mode,
      prompt,
      target,
      protect,
    } = draft.request
    await this.check(photoId, draft.witness, draft.abort.signal)
    const repairs = (await this.owner.edits(photoId)).settings.retouch ?? []
    draft.abort.signal.throwIfAborted()
    const asset = this.pixels(draft, draft.preview!.variant)
    const original = repairs.find((repair) => repair.id === repairId)
    const updated: RetouchRepair = {
      id: original?.id ?? randomUUID(),
      name: original?.name ?? (mode === 'fill' ? 'Fill' : 'Remove'),
      enabled: original?.enabled ?? true,
      mode,
      prompt: prompt.trim(),
      ...placement(draft),
      assetId: asset.id,
      ...(asset.texture ? { textureSha256: hash(asset.texture.pixels) } : {}),
      targetFeatherPx: target.featherPx,
      protectFeatherPx: protect.featherPx,
    }
    return this.owner.commit(
      photoId,
      revision,
      original
        ? repairs.map((repair) => (repair === original ? updated : repair))
        : [...repairs, updated],
      asset,
      draft.abort.signal,
    )
  }

  async update(request: UpdateRetouchRequest) {
    validateUpdateRetouch(request)
    this.assertActive(request.photoId)
    const state = await this.owner.edits(request.photoId)
    if (state.revision !== request.expectedRevision) throw new Error('Retouch revision changed.')
    const repairs = state.settings.retouch ?? []
    if (!repairs.some((repair) => repair.id === request.repairId))
      throw new Error('The saved repair is unavailable.')
    const next = request.remove
      ? repairs.filter((repair) => repair.id !== request.repairId)
      : repairs.map((repair) =>
          repair.id !== request.repairId
            ? repair
            : {
                ...repair,
                name: request.name?.trim() ?? repair.name,
                enabled: request.enabled ?? repair.enabled,
              },
        )
    if (JSON.stringify(next) === JSON.stringify(repairs)) return state
    this.assertActive(request.photoId)
    return this.owner.commit(request.photoId, request.expectedRevision, next)
  }

  async cancel(id: string, scope: 'generation' | 'draft' = 'draft') {
    validateRetouchId(id)
    if (scope !== 'generation' && scope !== 'draft')
      throw new Error('Invalid Retouch cancellation scope.')
    if (this.draft?.id === id && this.draft.textureAbort && !this.draft.consoleScope) {
      this.draft.textureAbort.abort(cancelled())
      await this.draft.work?.catch(() => undefined)
    }
    if (this.job?.draft.id === id && !this.job.draft.consoleScope) {
      const job = this.job
      job.abort.abort(cancelled())
      await job.work.catch(() => undefined)
    }
    if (
      scope === 'draft' &&
      this.draft?.id === id &&
      !this.draft.consoleScope &&
      !this.draft.applying
    )
      await this.releaseDraft(this.draft)
  }

  async discardForConsole(id: string, scope: AbortSignal) {
    const draft = this.lookup(id, scope)
    const job = this.job?.draft === draft ? this.job.work : undefined
    await Promise.all([this.releaseDraft(draft), job?.catch(() => undefined)])
  }

  invalidate(photoId: string) {
    if (this.proposal?.photoId === photoId) this.proposal = undefined
    if (this.preparation?.photoId === photoId) this.preparation.abort.abort(cancelled())
    if (this.draft?.request.photoId === photoId)
      void this.releaseDraft(this.draft).catch(() => undefined)
  }

  async beginRemoval(photoId: string) {
    this.removing.add(photoId)
    const works = [
      this.preparation?.photoId === photoId ? this.preparation.work : undefined,
      this.job?.draft.request.photoId === photoId ? this.job.work : undefined,
      this.draft?.request.photoId === photoId ? this.draft.work : undefined,
    ]
    this.invalidate(photoId)
    await Promise.allSettled(works)
  }

  endRemoval(photoId: string) {
    this.removing.delete(photoId)
  }

  async close() {
    this.closed = true
    const works = [this.preparation?.work, this.job?.work, this.draft?.work, this.preference]
    this.setPhoto(null)
    await Promise.allSettled(works)
    await rm(join(this.root, 'drafts'), { recursive: true, force: true })
  }

  private lookup(id: string, consoleScope?: AbortSignal) {
    validateRetouchId(id)
    if (this.draft?.id !== id || this.draft.consoleScope !== consoleScope) throw cancelled()
    consoleScope?.throwIfAborted()
    this.assertActive(this.draft.request.photoId)
    this.draft.abort.signal.throwIfAborted()
    return this.draft
  }

  private assertActive(photoId: string) {
    if (this.closed || this.activePhoto !== photoId || this.removing.has(photoId)) throw cancelled()
  }

  private async check(photoId: string, expected: string, signal: AbortSignal) {
    signal.throwIfAborted()
    this.assertActive(photoId)
    const current = await this.owner.source(photoId)
    signal.throwIfAborted()
    this.assertActive(photoId)
    if (witness(current) !== expected)
      throw new Error('The photo or its Retouch source changed. Prepare the draft again.')
  }

  private pixels(draft: Draft, variant: RetouchPreviewVariant): RetouchAsset {
    return {
      id: randomUUID(),
      patch: draft.candidate!,
      texture: variant === 'refined' ? draft.refined : draft.baseTexture,
      coverage: draft.crop.coverage,
      target: draft.crop.target,
      protect: draft.crop.protect,
    }
  }

  private async dropPreview(draft: Draft) {
    const { preview, directory } = draft
    draft.preview = undefined
    draft.directory = undefined
    if (preview && !draft.consoleScope) await this.owner.release(preview.token)
    if (directory) await rm(directory, { recursive: true, force: true })
  }

  private async drop(draft?: Draft) {
    if (!draft) return
    draft.detachConsoleScope?.()
    draft.abort.abort(cancelled())
    await draft.work?.catch(() => undefined)
    await this.dropPreview(draft)
  }

  private async releaseDraft(draft: Draft) {
    if (this.draft !== draft) return
    this.draft = undefined
    await this.drop(draft)
  }

  private async withConsoleLifetime<T>(
    draft: Draft,
    lifetime: AbortSignal | undefined,
    run: () => Promise<T>,
  ) {
    let cleanup: Promise<void> | undefined
    const expire = () => {
      cleanup = this.releaseDraft(draft).catch(() => undefined)
    }
    lifetime?.addEventListener('abort', expire, { once: true })
    try {
      if (lifetime?.aborted) {
        expire()
        lifetime.throwIfAborted()
      }
      return await run()
    } finally {
      lifetime?.removeEventListener('abort', expire)
      await cleanup
    }
  }
}

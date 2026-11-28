import {
  validateHdrRetouchMapping,
  validateRetouchColorMatch,
  validateRetouchProviderSide,
} from './retouch-render'
import {
  retouchLimits,
  retouchUuid,
  type PrepareRetouchRequest,
  type RetouchAlignmentGuide,
  type RetouchBounds,
  type RetouchCoverageDraft,
  type RetouchProposal,
  type RetouchRepair,
  type UpdateRetouchRequest,
} from './retouch'
import { validateMaskStroke } from './mask-brush'

function fields(
  value: unknown,
  required: string[],
  optional: string[] = [],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !required.every((key) => Object.hasOwn(value, key)) ||
    Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
  )
    throw new Error('Invalid Retouch request.')
}

export function validateRetouchId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !retouchUuid.test(id))
    throw new Error('Invalid Retouch identifier.')
}

export function validateRetouchPhoto(photoId: unknown, revision: unknown) {
  if (
    typeof photoId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(photoId) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    throw new Error('Invalid Retouch photograph or revision.')
}

function validFeather(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value * 2) &&
    value >= 0 &&
    value <= retouchLimits.featherPx
  )
}

function validateCoverage(coverage: RetouchCoverageDraft): void {
  fields(coverage, ['strokes', 'featherPx'], ['source'])
  if (
    !validFeather(coverage.featherPx) ||
    !Array.isArray(coverage.strokes) ||
    coverage.strokes.length > retouchLimits.strokes
  )
    throw new Error('Invalid Retouch brush or feather.')
  let points = 0
  for (const stroke of coverage.strokes) {
    validateMaskStroke(stroke)
    points += stroke.points.length
  }
  if (points > retouchLimits.points) throw new Error('The Retouch draft has too many brush points.')
  const source = coverage.source
  if (source === undefined) return
  if (source?.kind === 'mask' || source?.kind === 'object') {
    fields(source, ['kind', 'id'])
    validateRetouchId(source.id)
    return
  }
  fields(source, ['kind', 'x', 'y', 'width', 'height'])
  if (
    source.kind !== 'rectangle' ||
    ![source.x, source.y, source.width, source.height].every(
      (n) => typeof n === 'number' && Number.isFinite(n),
    ) ||
    source.x < 0 ||
    source.y < 0 ||
    source.width <= 0 ||
    source.height <= 0 ||
    source.x + source.width > 1.000000000001 ||
    source.y + source.height > 1.000000000001
  )
    throw new Error('Retouch requires a rectangle within the canonical source.')
}

function validateInstruction(mode: unknown, prompt: unknown) {
  if (
    (mode !== 'remove' && mode !== 'fill') ||
    typeof prompt !== 'string' ||
    prompt.length > retouchLimits.prompt ||
    prompt.includes('\0')
  )
    throw new Error('Invalid Retouch mode or instruction.')
}

export function validateRetouchAlignmentGuides(
  guides: unknown,
): asserts guides is RetouchAlignmentGuide[] | undefined {
  if (guides === undefined) return
  if (!Array.isArray(guides) || guides.length > retouchLimits.alignmentGuides)
    throw new Error('Invalid Retouch alignment guides.')
  const validatePoint = (point: unknown) => {
    fields(point, ['x', 'y'])
    const { x, y } = point
    if (![x, y].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1))
      throw new Error('Retouch alignment guides must use normalized canonical coordinates.')
    return point as RetouchAlignmentGuide['from']
  }
  for (const guide of guides) {
    fields(guide, ['from', 'to'])
    const from = validatePoint(guide.from)
    const to = validatePoint(guide.to)
    if (from.x === to.x && from.y === to.y)
      throw new Error('A Retouch alignment guide needs two distinct points.')
  }
}

export function validatePrepareRetouch(request: PrepareRetouchRequest): void {
  fields(
    request,
    ['photoId', 'expectedRevision', 'target', 'protect', 'mode', 'prompt'],
    ['repairId', 'reuseCandidateId', 'regenerate', 'alignmentGuides'],
  )
  validateRetouchPhoto(request.photoId, request.expectedRevision)
  validateCoverage(request.target)
  validateCoverage(request.protect)
  validateInstruction(request.mode, request.prompt)
  validateRetouchAlignmentGuides(request.alignmentGuides)
  if (request.repairId !== undefined) validateRetouchId(request.repairId)
  if (request.reuseCandidateId !== undefined) validateRetouchId(request.reuseCandidateId)
  if (request.regenerate !== undefined && typeof request.regenerate !== 'boolean')
    throw new Error('Invalid Retouch regeneration option.')
}

export function validateRetouchProposal(proposal: RetouchProposal): void {
  validateRetouchPhoto(proposal.photoId, proposal.expectedRevision)
  validateCoverage(proposal.target)
  validateInstruction(proposal.mode, proposal.prompt)
  if (proposal.target.source?.kind !== 'rectangle' || proposal.target.strokes.length > 0)
    throw new Error('Console Retouch proposals require a canonical source rectangle.')
  if (proposal.mode === 'fill' && !proposal.prompt.trim())
    throw new Error('A Fill proposal requires an instruction.')
}

export function validateUpdateRetouch(request: UpdateRetouchRequest): void {
  fields(request, ['photoId', 'expectedRevision', 'repairId'], ['name', 'enabled', 'remove'])
  validateRetouchPhoto(request.photoId, request.expectedRevision)
  validateRetouchId(request.repairId)
  if (request.remove !== undefined) {
    if (request.remove !== true || request.name !== undefined || request.enabled !== undefined)
      throw new Error('Invalid Retouch removal.')
  } else if (
    (request.name === undefined && request.enabled === undefined) ||
    (request.name !== undefined &&
      (typeof request.name !== 'string' || !validName(request.name.trim()))) ||
    (request.enabled !== undefined && typeof request.enabled !== 'boolean')
  )
    throw new Error('Invalid Retouch repair update.')
}

function validName(name: unknown): boolean {
  return (
    typeof name === 'string' &&
    name.trim().length > 0 &&
    name.length <= retouchLimits.name &&
    !Array.from(name).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
}

function validBounds(bounds: RetouchBounds): boolean {
  return (
    !!bounds &&
    [bounds.x, bounds.y, bounds.size].every(Number.isSafeInteger) &&
    bounds.x >= 0 &&
    bounds.y >= 0 &&
    bounds.size > 0 &&
    bounds.size <= retouchLimits.nativeContextSide &&
    bounds.x + bounds.size <= 32768 &&
    bounds.y + bounds.size <= 32768
  )
}

export function validateRetouchStack(value: unknown): asserts value is RetouchRepair[] {
  if (!Array.isArray(value) || value.length > retouchLimits.repairs)
    throw new Error('Invalid Retouch repair list.')
  const ids = new Set<string>()
  for (const repair of value as RetouchRepair[]) {
    fields(
      repair,
      [
        'id',
        'name',
        'enabled',
        'mode',
        'prompt',
        'bounds',
        'assetId',
        'targetFeatherPx',
        'protectFeatherPx',
      ],
      ['hdr', 'providerSide', 'colorMatch', 'textureSha256'],
    )
    if (
      repair.textureSha256 !== undefined &&
      (repair.hdr ||
        typeof repair.textureSha256 !== 'string' ||
        !/^[0-9a-f]{64}$/.test(repair.textureSha256))
    )
      throw new Error('Invalid saved SDR texture identity.')
    if (repair.hdr !== undefined) validateHdrRetouchMapping(repair.hdr)
    if (repair.colorMatch !== undefined) validateRetouchColorMatch(repair.colorMatch, repair.hdr)
    validateRetouchId(repair.id)
    validateRetouchId(repair.assetId)
    validateInstruction(repair.mode, repair.prompt)
    if (
      ids.has(repair.id) ||
      !validName(repair.name) ||
      typeof repair.enabled !== 'boolean' ||
      !validBounds(repair.bounds) ||
      !validFeather(repair.targetFeatherPx) ||
      !validFeather(repair.protectFeatherPx)
    )
      throw new Error('Invalid Retouch repair.')
    validateRetouchProviderSide(repair.bounds.size, repair.providerSide)
    ids.add(repair.id)
  }
}

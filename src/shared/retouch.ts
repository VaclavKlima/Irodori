import type { HdrRetouchMapping, RetouchColorMatch } from './retouch-render'
import type { MaskStroke } from './mask-brush'

export type RetouchMode = 'remove' | 'fill'
export type RetouchPreviewVariant = 'original' | 'fill' | 'refined'
export interface TextureRefinementResult {
  available: boolean
  message: string
}
export type RetouchSourceKind = 'sdr-raster' | 'sony-raw-hdr'

/** An integer square on the original oriented native grid. */
export interface RetouchBounds {
  x: number
  y: number
  size: number
}

export interface RetouchRepair {
  id: string
  name: string
  enabled: boolean
  mode: RetouchMode
  prompt: string
  bounds: RetouchBounds
  /** Immutable catalog version containing painted coverage and candidate pixels. */
  assetId: string
  /** Pins the optional native texture in this immutable asset version. */
  textureSha256?: string
  targetFeatherPx: number
  protectFeatherPx: number
  /** Disclosed provider square for a patch generated below the native grid size. */
  providerSide?: number
  hdr?: HdrRetouchMapping
  colorMatch?: RetouchColorMatch
}

export type RetouchCoverageSource =
  | { kind: 'mask' | 'object'; id: string }
  | { kind: 'rectangle'; x: number; y: number; width: number; height: number }

export interface RetouchCoverageDraft {
  source?: RetouchCoverageSource
  strokes: MaskStroke[]
  featherPx: number
}

/** One straight edge to continue in the canonical normalized source grid. */
export interface RetouchAlignmentGuide {
  from: { x: number; y: number }
  to: { x: number; y: number }
}

export interface PrepareRetouchRequest {
  photoId: string
  expectedRevision: number
  repairId?: string
  target: RetouchCoverageDraft
  protect: RetouchCoverageDraft
  mode: RetouchMode
  prompt: string
  alignmentGuides?: RetouchAlignmentGuide[]
  reuseCandidateId?: string
  regenerate?: boolean
}

export interface PreparedRetouch {
  id: string
  bounds: RetouchBounds
  providerSide: number
  contextPng: string
  guidePng: string
  targetPng: string
  protectPng: string
  hasCandidate: boolean
  canColorMatch: boolean
  canNativeColorMatch?: boolean
  colorMatched: boolean
  nativeColorMatched?: boolean
  targetFeatherPx: number
  protectFeatherPx: number
}

export interface RetouchProposal {
  photoId: string
  expectedRevision: number
  target: RetouchCoverageDraft
  mode: RetouchMode
  prompt: string
}

export type RetouchColorMatchChoice = boolean | 'native' | 'previous'

export interface RetouchStatus {
  source?: RetouchSourceKind
  available: boolean
  textureAvailable?: boolean
  enabled: boolean
  reason?: string
  proposal?: RetouchProposal
}

export interface RetouchProgress {
  id: string
  phase: 'connecting' | 'generating' | 'validating' | 'matching'
}

export type RetouchGenerationResult =
  | { phase: 'ready'; colorMatched: boolean; message?: string }
  | { phase: 'cancelled' }
  | { phase: 'failed'; message: string; code: 'sign-in' | 'unavailable' | 'timeout' | 'failed' }

export interface UpdateRetouchRequest {
  photoId: string
  expectedRevision: number
  repairId: string
  name?: string
  enabled?: boolean
  remove?: true
}

export const retouchLimits = {
  contextSide: 1024,
  nativeContextSide: 3072,
  candidateSide: 2048,
  candidateBytes: 16 * 1024 * 1024,
  timeoutMs: 120_000,
  repairs: 32,
  strokes: 64,
  points: 16384,
  alignmentGuides: 12,
  name: 80,
  prompt: 2000,
  featherPx: 64,
} as const

export const retouchUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

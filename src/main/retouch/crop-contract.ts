import type { MaskGeometry } from '../../shared/mask-geometry'
import type { HdrRetouchMapping, RetouchColorMatch } from '../../shared/retouch-render'
import type {
  RetouchAlignmentGuide,
  RetouchBounds,
  RetouchCoverageSource,
} from '../../shared/retouch'

type NativeGrid = { width: number; height: number }

export interface RetouchCropJob extends NativeGrid {
  kind: 'crop'
  sourcePath: string
  /** Present for corrected, uncropped scene-linear Rec.2020 RAW working pixels. */
  hdrSource?: {
    geometry: MaskGeometry
    mapping?: HdrRetouchMapping
  }
  target: string
  protect?: string
  targetUnfeathered: string
  protectUnfeathered?: string
  alignmentGuides?: RetouchAlignmentGuide[]
  bounds?: RetouchBounds
}

export interface RetouchBaseJob extends NativeGrid {
  kind: 'base'
  input:
    | Extract<RetouchCoverageSource, { kind: 'rectangle' }>
    | { kind: 'saved'; bounds: RetouchBounds; pixelsBase64: string }
}

export interface RetouchCropResult {
  bounds: RetouchBounds
  providerSide: number
  hdr?: HdrRetouchMapping
  context: Uint8Array
  guide: Uint8Array
  targetOverlay: Uint8Array
  protectOverlay: Uint8Array
  coverage: Uint8Array
  target: Uint8Array
  protect: Uint8Array
}

export interface RetouchColorMatchJob {
  kind: 'color-match'
  contextPng: string
  candidatePng: string
  coverage: string
  target: string
  protect: string
  nativeSide: number
  hdr?: HdrRetouchMapping
}

export interface RetouchColorMatchResult {
  colorMatch: RetouchColorMatch | null
}

export type RetouchCropRequest = RetouchCropJob | RetouchBaseJob | RetouchColorMatchJob
type CropMetadata = 'bounds' | 'providerSide' | 'hdr'

export type RetouchCropWireResult = Pick<RetouchCropResult, CropMetadata> &
  Record<Exclude<keyof RetouchCropResult, CropMetadata>, string>

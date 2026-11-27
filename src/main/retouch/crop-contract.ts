import type { RGB } from '../../shared/hdr'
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

export interface SeamProbe {
  x: number
  y: number
  reference: RGB
}

export interface RetouchCropResult {
  bounds: RetouchBounds
  providerSide: number
  hdr?: HdrRetouchMapping
  probes: SeamProbe[]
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
  probes?: SeamProbe[]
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

export interface TextureMasks {
  target: string[]
  protect: string[]
}
export interface TextureImageJob extends NativeGrid {
  kind: 'texture-image'
  sourcePath: string
  box?: import('../../shared/retouch-texture').TextureRect
  masks?: TextureMasks
}
export interface TextureSampleJob extends NativeGrid {
  kind: 'texture-sample'
  sourcePath: string
  suggestion: import('../../shared/retouch-texture').TextureSuggestion
  bounds: RetouchBounds
  masks: TextureMasks
  coverage: string
}
export type RetouchCropRequest =
  RetouchCropJob | RetouchBaseJob | RetouchColorMatchJob | TextureImageJob | TextureSampleJob
type CropMetadata = 'bounds' | 'providerSide' | 'hdr' | 'probes'

export type RetouchCropWireResult = Pick<RetouchCropResult, CropMetadata> &
  Record<Exclude<keyof RetouchCropResult, CropMetadata>, string>

import type { WhiteBalanceProfile } from './white-balance'
import type { AdjustmentParameters } from './adjustments'
import type { DisplayTransform } from './adjustments'
import type { ProcessingIdentity, HdrWorkingAsset } from './hdr'
export const PROCESSING_METADATA_VERSION = 5
export const correctionKinds = ['distortion', 'vignetting', 'chromaticAberration'] as const
export type CorrectionKind = (typeof correctionKinds)[number]
export type LensSettings = Record<CorrectionKind, boolean>
export const automaticLensSettings: LensSettings = {
  distortion: true,
  vignetting: true,
  chromaticAberration: true,
}
export const noLensSettings: LensSettings = {
  distortion: false,
  vignetting: false,
  chromaticAberration: false,
}

/** Provider-neutral radial splines. Radius is measured in sensor half-diagonals. */
export interface RadialTable {
  radii: number[]
  values: number[]
}
export interface LensProfile {
  provider: string
  version: string
  label: string
  identity: string
  distortion?: RadialTable
  vignetting?: RadialTable
  chromaticAberration?: { red: RadialTable; blue: RadialTable }
  unavailable: Partial<Record<CorrectionKind, string>>
}
export interface HeicMetadata {
  width: number
  height: number
  bitDepth: number
  gainMap?:
    | { state: 'supported'; encoding: 'iso-21496-1-heic' | 'apple-heic'; headroom: number }
    | { state: 'sdr-only'; reason: string }
}

/** JPEG's existing persisted descriptor and HEIC have the same rendition routing. */
export function authoredGainMap(source?: Pick<ProcessingMetadata, 'heic' | 'hdrJpeg'>) {
  return source?.heic?.gainMap ?? source?.hdrJpeg
}

export interface ProcessingMetadata {
  heic?: HeicMetadata
  hdrJpeg?:
    | { version: 1; state: 'supported'; headroom: number }
    | { version: 1; state: 'sdr-only'; reason: string }
  capturedAt?: string
  capture?: import('./merge').MergeCapture
  mergeMaster?: { asset: HdrWorkingAsset; recipe: import('./merge').MergeRecipe }
  hdrEligible?: boolean
  whiteBalance?: WhiteBalanceProfile
  version: number
  make?: string
  model?: string
  lens?: string
  focalLength?: number
  aperture?: number
  orientation?: number
  lensProfile: LensProfile
}
export interface LensState {
  fixed?: boolean
  photoId: string
  revision: number
  settings: LensSettings
  profile: LensProfile
}
export interface ProcessingOptions {
  /** Fingerprint of the verified original or published merge master. */
  sourceSha256?: string
  depthBlur?: import('./depth-blur').DepthRender
  depthAdmission?: import('./crop-resources').CropAdmission
  /** Creation-ordered enabled repairs, resolved only by the main process. */
  retouch?: import('./retouch-render').RetouchRenderRepair[]
  /** Current render admission, independent of the saved edit state. */
  retouchAdmission?: import('./detail-resources').DetailAdmission
  /** Source-stage controls, separate from downstream point adjustments. */
  noiseReduction?: import('./spatial-detail').NoiseReductionSettings
  detailSharpening?: import('./spatial-detail').DetailSharpeningSettings
  /** Committed geometry; prepared-source identities deliberately remain uncropped. */
  upscaling?: import('./upscaling').UpscalingSettings
  crop?: import('./crop').CropSettings
  /** Main-owned admission and display snapshot; never a renderer-supplied path. */
  firstSurface?: import('./hdr-first-surface').HdrFirstSurfacePreparation
  /** Display-only controls for Fit, before native Detail and crop on a fresh or cached RAW. */
  interactiveFit?: import('./edited-view').FitViewport & {
    /** Background generation never acquires the editor's redisplay slot. */
    background?: true
    crop: import('./crop').CropSettings
    noiseReduction: import('./spatial-detail').NoiseReductionSettings
    detailSharpening: import('./spatial-detail').DetailSharpeningSettings
  }
  processing?: ProcessingIdentity
  /** Pinned uncropped RAW pixels before Depth. Unlike workingAsset this
   * source must be transformed, never presented as the saved result. */
  rawDepthParent?: {
    key: string
    asset: NonNullable<ProcessingOptions['workingAsset']>
    appliedCorrections?: LensSettings
  }
  /** Main-process owned cache asset, never accepted from the renderer. */
  workingAsset?: {
    maskGeometry?: import('./mask-geometry').MaskGeometry
    path: string
    width: number
    height: number
    byteLength: number
    sha256: string
    transform: DisplayTransform
    hdr?: HdrWorkingAsset
  }
  adjustments?: AdjustmentParameters
  prepareLinear?: boolean
  workingOnly?: boolean
  metadata: ProcessingMetadata
  settings: LensSettings
  revision: number
}
export function appliedCorrections(profile: LensProfile, settings: LensSettings): LensSettings {
  return {
    distortion: settings.distortion && !!profile.distortion,
    vignetting: settings.vignetting && !!profile.vignetting,
    chromaticAberration: settings.chromaticAberration && !!profile.chromaticAberration,
  }
}

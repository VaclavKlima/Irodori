import type { RetouchRepair } from './retouch'
import { objectSelectionCapabilities } from './object-selection'
import { validateMaskGeometry } from './mask-geometry'
import {
  maskCapabilities,
  validateMaskStack,
  validateResolvedMasks,
  type MaskDescriptor,
  type MaskStrokeChunk,
} from './masks'
import { editTransferCapabilities } from './edit-transfer-controls'
import {
  identityToneCurves,
  mergeToneCurves,
  validateToneCurves,
  validateToneCurvesPatch,
  toneCurveCapabilities,
  type ToneCurves,
  type ToneCurvesPatch,
} from './tone-curves'
import {
  asShot,
  validateWhiteBalance,
  type WhiteBalance,
  type WhiteBalanceProfile,
} from './white-balance'
import { neutralAdjustments, type AdjustmentParameters } from './adjustments'
import { automaticLensSettings, correctionKinds, type LensSettings } from './lens'
import type { ProcessingIdentity } from './hdr'
import { identityCrop, validateCrop, type CropSettings } from './crop'
import {
  mergeColorMixer,
  neutralColorMixer,
  validateColorMixer,
  validateColorMixerPatch,
  type ColorMixerPatch,
  type ColorMixerSettings,
} from './color-mixer'
import {
  mergeColorGrading,
  neutralColorGrading,
  validateColorGrading,
  validateColorGradingPatch,
  type ColorGradingPatch,
  type ColorGradingSettings,
} from './color-grading'
import { creativeColorCapabilities } from './creative-color-controls'
import {
  neutralNoiseReduction,
  neutralDetailSharpening,
  type NoiseReductionSettings,
  type DetailSharpeningSettings,
} from './spatial-detail'
import {
  mergeNoiseReduction,
  mergeDetailSharpening,
  validateNoiseReductionPatch,
  validateDetailSharpeningPatch,
  type NoiseReductionPatch,
  type DetailSharpeningPatch,
  detailCapabilities,
} from './detail-controls'

import {
  nativeUpscaling,
  upscalingCapabilities,
  validateUpscaling,
  type UpscalingSettings,
} from './upscaling'

export const SETTINGS_VERSION = 22
export const editCapabilities = {
  settingsVersion: SETTINGS_VERSION,
  objectSelection: objectSelectionCapabilities,
  masks: maskCapabilities,
  upscaling: upscalingCapabilities,
  editTransfer: editTransferCapabilities,
  curves: toneCurveCapabilities,
  ...creativeColorCapabilities,
  ...detailCapabilities,
}
export type EditCapabilities = typeof editCapabilities
export type EditFlushScope = { kind: 'all' } | { kind: 'photos'; photoIds: string[] }

export interface EditSettings extends Omit<AdjustmentParameters, 'localMasks' | 'maskGeometry'> {
  version: typeof SETTINGS_VERSION
  maskStack: MaskDescriptor[]
  depthBlur?: import('./depth-blur').DepthEdit
  retouch?: RetouchRepair[]
  curves: ToneCurves
  noiseReduction: NoiseReductionSettings
  detailSharpening: DetailSharpeningSettings
  colorMixer: ColorMixerSettings
  colorGrading: ColorGradingSettings
  upscaling: UpscalingSettings
  crop: CropSettings
  processing: ProcessingIdentity
  whiteBalance: WhiteBalance
  lens: LensSettings
}
export interface EditPatch extends Partial<
  Omit<
    AdjustmentParameters,
    'colorMixer' | 'colorGrading' | 'curves' | 'localMasks' | 'maskGeometry'
  >
> {
  curves?: ToneCurvesPatch
  colorMixer?: ColorMixerPatch
  colorGrading?: ColorGradingPatch
  noiseReduction?: NoiseReductionPatch
  detailSharpening?: DetailSharpeningPatch
  upscaling?: UpscalingSettings
  crop?: CropSettings
  lens?: Partial<LensSettings>
}
export interface EditState {
  maskContent?: MaskStrokeChunk[]
  maskBases?: import('./masks').MaskBaseContent[]
  heic?: import('./lens').ProcessingMetadata['heic']
  hdrJpeg?: import('./lens').ProcessingMetadata['hdrJpeg']
  referenceWhiteBalance?: boolean
  hdrEligible?: boolean
  whiteBalanceProfile?: WhiteBalanceProfile
  photoId: string
  revision: number
  settings: EditSettings
  canUndo: boolean
  canRedo: boolean
}
export interface EditSnapshot {
  settings: EditSettings
  createdAt: string
}
export interface EditHistory extends EditState {
  cursor: number
  snapshots: EditSnapshot[]
}
export function initialSettings(lens = automaticLensSettings): EditSettings {
  return {
    version: SETTINGS_VERSION,
    maskStack: [],
    curves: structuredClone(identityToneCurves),
    crop: { ...identityCrop },
    upscaling: { ...nativeUpscaling },
    noiseReduction: { ...neutralNoiseReduction },
    detailSharpening: { ...neutralDetailSharpening },
    processing: 'display-referred-v1',
    ...neutralAdjustments,
    whiteBalance: asShot,
    colorMixer: structuredClone(neutralColorMixer),
    colorGrading: structuredClone(neutralColorGrading),
    lens: { ...lens },
  }
}
export function validatePatch(value: unknown): asserts value is EditPatch {
  validateFields(value, 'patch')
}
/** Processing requests require complete groups, while the edit API accepts partial changes. */
export function validateProcessingPatch(
  value: unknown,
): asserts value is Partial<AdjustmentParameters> {
  validateFields(value, 'full')
}
export function mergeEditPatch(base: EditSettings, patch: EditPatch): EditSettings {
  validatePatch(patch)
  validateMaskStack(base.maskStack ?? [])
  return structuredClone({
    ...base,
    ...patch,
    curves: patch.curves ? mergeToneCurves(base.curves, patch.curves) : base.curves,
    noiseReduction: patch.noiseReduction
      ? mergeNoiseReduction(base.noiseReduction, patch.noiseReduction)
      : base.noiseReduction,
    detailSharpening: patch.detailSharpening
      ? mergeDetailSharpening(base.detailSharpening, patch.detailSharpening)
      : base.detailSharpening,
    lens: { ...base.lens, ...patch.lens },
    colorMixer: patch.colorMixer
      ? mergeColorMixer(base.colorMixer, patch.colorMixer)
      : base.colorMixer,
    colorGrading: patch.colorGrading
      ? mergeColorGrading(base.colorGrading, patch.colorGrading)
      : base.colorGrading,
  })
}
function validateFields(value: unknown, creative: 'patch' | 'full'): asserts value is EditPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid edit patch.')
  const patch = value as EditPatch
  if (
    Object.keys(patch).some(
      (key) =>
        ![
          ...(creative === 'patch'
            ? ['noiseReduction', 'detailSharpening', 'upscaling']
            : ['localMasks', 'maskGeometry']),
          'exposureEv',
          'contrast',
          'highlights',
          'shadows',
          'whites',
          'blacks',
          'saturation',
          'vibrance',
          'whiteBalance',
          'lens',
          'crop',
          'colorMixer',
          'colorGrading',
          'curves',
        ].includes(key),
    )
  )
    throw new Error('Unknown adjustment.')
  if (creative === 'full') {
    const full = patch as Partial<AdjustmentParameters>
    if (full.localMasks !== undefined) validateResolvedMasks(full.localMasks)
    if (full.maskGeometry !== undefined) validateMaskGeometry(full.maskGeometry)
  }
  if ('noiseReduction' in patch) validateNoiseReductionPatch(patch.noiseReduction)
  if ('detailSharpening' in patch) validateDetailSharpeningPatch(patch.detailSharpening)
  if ('curves' in patch) {
    if (creative === 'full') validateToneCurves(patch.curves)
    else validateToneCurvesPatch(patch.curves)
  }
  if ('colorMixer' in patch) {
    if (creative === 'full') validateColorMixer(patch.colorMixer)
    else validateColorMixerPatch(patch.colorMixer)
  }
  if ('colorGrading' in patch) {
    if (creative === 'full') validateColorGrading(patch.colorGrading)
    else validateColorGradingPatch(patch.colorGrading)
  }
  if ('upscaling' in patch) validateUpscaling(patch.upscaling)
  if ('crop' in patch) validateCrop(patch.crop)
  if ('whiteBalance' in patch) validateWhiteBalance(patch.whiteBalance)
  if (
    'exposureEv' in patch &&
    (typeof patch.exposureEv !== 'number' ||
      !Number.isFinite(patch.exposureEv) ||
      patch.exposureEv < -5 ||
      patch.exposureEv > 5 ||
      Math.abs(patch.exposureEv * 100 - Math.round(patch.exposureEv * 100)) > 1e-8)
  )
    throw new Error('Exposure must be between -5 and +5 EV in steps of 0.01 EV.')
  if (
    'contrast' in patch &&
    (typeof patch.contrast !== 'number' ||
      !Number.isInteger(patch.contrast) ||
      patch.contrast < -100 ||
      patch.contrast > 100)
  )
    throw new Error('Contrast must be an integer between -100 and +100.')
  if (
    'highlights' in patch &&
    (typeof patch.highlights !== 'number' ||
      !Number.isInteger(patch.highlights) ||
      patch.highlights < -100 ||
      patch.highlights > 100)
  )
    throw new Error('Highlights must be an integer between -100 and +100.')
  for (const key of ['shadows', 'whites', 'blacks', 'saturation', 'vibrance'] as const) {
    const value = patch[key]
    if (
      key in patch &&
      (typeof value !== 'number' || !Number.isInteger(value) || value < -100 || value > 100)
    )
      throw new Error(
        `${key[0].toUpperCase() + key.slice(1)} must be an integer between -100 and +100.`,
      )
  }
  if (
    'lens' in patch &&
    (!patch.lens ||
      typeof patch.lens !== 'object' ||
      Array.isArray(patch.lens) ||
      Object.entries(patch.lens).some(
        ([key, enabled]) =>
          !correctionKinds.includes(key as (typeof correctionKinds)[number]) ||
          typeof enabled !== 'boolean',
      ))
  )
    throw new Error('Invalid lens correction setting.')
}

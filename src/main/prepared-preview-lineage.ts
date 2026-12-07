import { createHash } from 'node:crypto'
import { isUpscaled, workingGeometry, type UpscalingSettings } from '../shared/upscaling'
import type { CropGeometry } from '../shared/crop'
import { SPATIAL_DETAIL_VERSION } from '../shared/spatial-detail'
import { cropGeometry } from '../shared/crop'
import type { CropSettings } from '../shared/crop'
import type { ProcessingOptions } from '../shared/lens'
import type { FullPreviewResult } from './preview-types'
import {
  detailLineageKey,
  detailPreparationKey,
  resolveDetailSettings,
  type DetailSourceLineage,
} from './processing/detail-identity'
import {
  croppedWorkingIdentity,
  currentWorkingIdentity,
  workingSourceIdentity,
} from './working-assets'

export interface PreparedPreviewLineage {
  readonly workingGrid?: WorkingGridControls
  readonly baseSourceKey?: string
  readonly cropSettings?: CropSettings
  readonly detailSource?: DetailSourceLineage
}

export interface WorkingGridControls {
  upscaling: UpscalingSettings
  noiseReduction: ReturnType<typeof resolveDetailSettings>['noiseReduction']
  detailSharpening: ReturnType<typeof resolveDetailSettings>['detailSharpening']
}

export function workingGridControls(options: ProcessingOptions): WorkingGridControls | undefined {
  if (!isUpscaled(options.upscaling)) return
  const { noiseReduction, detailSharpening } = resolveDetailSettings(options)
  return { upscaling: options.upscaling!, noiseReduction, detailSharpening }
}

export function workingGridKey(
  base: string,
  crop: CropGeometry,
  controls?: WorkingGridControls,
): string {
  const parent = croppedWorkingIdentity(base, crop)
  if (!controls) return parent
  const { width, height } = workingGeometry(crop, controls.upscaling)
  return createHash('sha256')
    .update(
      JSON.stringify([
        'working-rgba-lanczos3-v1',
        SPATIAL_DETAIL_VERSION,
        parent,
        crop.source.width,
        crop.source.height,
        width,
        height,
        controls.upscaling.version,
        controls.upscaling.method,
        controls.noiseReduction,
        controls.detailSharpening,
      ]),
    )
    .digest('hex')
}

/** Validate path-free lineage both before publication and when reopening disposable cache entries. */
export function validatePreparedPreviewLineage(
  frame: Pick<
    FullPreviewResult,
    'width' | 'height' | 'linear' | 'crop' | 'detail' | 'preparedMaskStack'
  >,
  sourceKey: string | undefined,
  lineage: PreparedPreviewLineage,
): void {
  if (frame.preparedMaskStack)
    throw new Error('A consumed mask rendition is not an unedited prepared source.')
  const detail = lineage.detailSource
  if (detail) {
    const key = detailLineageKey(detail),
      source = frame.crop?.source ?? frame
    if (
      source.width !== detail.asset.width ||
      source.height !== detail.asset.height ||
      (frame.crop ? lineage.baseSourceKey !== key : sourceKey !== key)
    )
      throw new Error('Invalid detail cache lineage.')
    if (frame.linear) {
      if (
        Boolean(frame.linear.hdr) !== Boolean(detail.asset.source) ||
        (frame.linear.hdr &&
          (JSON.stringify(frame.linear.hdr.source) !== JSON.stringify(detail.asset.source) ||
            JSON.stringify(frame.linear.hdr.whiteBalance) !==
              JSON.stringify(detail.asset.whiteBalance))) ||
        (!frame.linear.hdr &&
          JSON.stringify(frame.linear.transform) !== JSON.stringify(detail.asset.transform))
      )
        throw new Error('The detail cache source domain changed.')
    }
    if (
      frame.detail &&
      (frame.detail.key !== key ||
        frame.detail.sourceIdentity !== detail.sourceIdentity ||
        frame.detail.sourceSha256 !== detail.asset.sha256 ||
        detailPreparationKey(
          detail.sourceIdentity,
          detail.asset,
          frame.detail.noiseReduction,
          frame.detail.detailSharpening,
        ) !== key)
    )
      throw new Error('The detail worker returned inconsistent source identity.')
  } else if (frame.detail) throw new Error('Missing detail cache lineage.')

  if (frame.crop) {
    const crop = cropGeometry(frame.crop.source, lineage.cropSettings!),
      geometry = workingGeometry(crop, lineage.workingGrid?.upscaling)
    if (
      !lineage.cropSettings ||
      !/^[a-f0-9]{64}$/.test(lineage.baseSourceKey ?? '') ||
      geometry.identity ||
      geometry.width !== frame.width ||
      geometry.height !== frame.height ||
      JSON.stringify(geometry) !== JSON.stringify(frame.crop) ||
      workingGridKey(lineage.baseSourceKey!, crop, lineage.workingGrid) !== sourceKey
    )
      throw new Error('Invalid crop cache lineage.')
  } else if (lineage.cropSettings || lineage.baseSourceKey || lineage.workingGrid)
    throw new Error('Unexpected crop cache lineage.')
}

/** Current controls must identify the exact filtered source before optional geometry is applied. */
export function preparedWorkingIdentity(
  id: string,
  options: ProcessingOptions,
  workingOnly: boolean,
  entry: Pick<FullPreviewResult, 'width' | 'height' | 'crop' | 'preparedMaskStack'> &
    PreparedPreviewLineage,
  uncropped = false,
): string | undefined {
  if (entry.preparedMaskStack) return
  const settings = resolveDetailSettings(options),
    upstream = workingSourceIdentity(id, options, workingOnly)
  const grid = workingGridControls(options)
  if (grid) {
    if (uncropped) return entry.detailSource || entry.workingGrid ? undefined : upstream
    if (!entry.workingGrid || !entry.crop || !options.crop) return
    return workingGridKey(upstream, cropGeometry(entry.crop.source, options.crop), grid)
  }
  if (entry.workingGrid) return
  let key = upstream
  if (settings.active) {
    if (entry.detailSource?.sourceIdentity !== upstream) return
    key = detailPreparationKey(
      upstream,
      entry.detailSource.asset,
      settings.noiseReduction,
      settings.detailSharpening,
    )
  } else if (entry.detailSource) return
  return uncropped ? key : currentWorkingIdentity(key, entry.crop?.source ?? entry, options.crop)
}

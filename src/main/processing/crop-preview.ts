import { detailProofMemoryPlan } from '../../shared/detail-resources'
import { isUpscaled, workingGeometry } from '../../shared/upscaling'
import { prepareUpscaledAsset } from './upscaled-asset'
import { cropWorkingSource } from './cropped-asset'
import { join } from 'node:path'
import { CROP_GEOMETRY_VERSION, cropGeometry, type CropSettings } from '../../shared/crop'
import { CROP_FILTER_VERSION } from '../../shared/crop-filter'
import type { CropAdmission } from '../../shared/crop-resources'
import { hdrSourceVersion } from '../../shared/hdr'
import { neutralAdjustments } from '../../shared/adjustments'
import { frameByteLength } from '../../shared/preview-frame'
import type { ProcessingOptions } from '../../shared/lens'
import { appliedCorrections } from '../../shared/lens'
import type { FullPreviewResult } from '../preview-types'
import type { WorkingAsset } from '../working-assets'
import type { CropBackend } from './crop-bands'

export interface CropPreviewJob extends CropAdmission {
  readonly asset: WorkingAsset
  readonly settings: CropSettings
  readonly options: ProcessingOptions
  readonly workingOnly: boolean
  readonly backend: CropBackend
}

/** The caller owns an unpublished disposable directory and an independent uncropped source lease. */
export async function prepareCropPreview(
  output: string,
  job: CropPreviewJob,
  signal: AbortSignal,
  render: (options: ProcessingOptions) => Promise<FullPreviewResult>,
): Promise<FullPreviewResult> {
  signal.throwIfAborted()
  const frozen = structuredClone(job),
    { asset } = frozen,
    enlarged = isUpscaled(frozen.options.upscaling),
    geometry = workingGeometry(cropGeometry(asset, frozen.settings), frozen.options.upscaling)
  if (
    asset.byteLength !== frameByteLength(asset.width, asset.height) * 4 ||
    asset.byteLength > 512 * 1024 ** 2 ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    (asset.hdr &&
      (asset.hdr.width !== asset.width ||
        asset.hdr.height !== asset.height ||
        asset.hdr.byteLength !== asset.byteLength ||
        asset.hdr.sha256 !== asset.sha256))
  )
    throw new Error('Invalid crop working descriptor.')
  if (geometry.identity) throw new Error('Identity crop must reuse its uncropped cache entry.')
  if (frozen.workingOnly && !asset.hdr) throw new Error('This source has no HDR working rendition.')
  const outputPath = join(output, 'linear.f32'),
    // Charge final working-frame readback and RGBA while earlier source storage can still be live.
    finalBytes = frozen.workingOnly ? 0 : geometry.width * geometry.height * 20,
    admission = {
      policy: frozen.policy,
      reservation: {
        ramBytes: frozen.reservation.ramBytes + finalBytes,
        vramBytes: frozen.reservation.vramBytes,
      },
    }
  if (
    enlarged &&
    !frozen.workingOnly &&
    !detailProofMemoryPlan(geometry, frozen, {
      hdr: !!asset.hdr,
      authoredHdr: !!asset.hdr?.source.display,
      preferGpu: true,
    }).accepted
  )
    throw new Error('Working image preview exceeds the managed memory budgets.')
  const { working, backend, fallback, adapter } = enlarged
    ? await prepareUpscaledAsset(
        outputPath,
        asset,
        frozen.settings,
        frozen.options,
        admission,
        signal,
      )
    : await cropWorkingSource(asset, frozen.settings, outputPath, admission, frozen.backend, signal)
  signal.throwIfAborted()
  const linear = {
    maskGeometry: working.maskGeometry,
    byteLength: working.byteLength,
    sha256: working.sha256,
    transform: working.transform,
    ...(working.hdr ? { hdr: working.hdr } : {}),
  }
  const suffix = `${CROP_GEOMETRY_VERSION}-${geometry.pixelAligned ? 'native-copy-v1' : CROP_FILTER_VERSION}-${linear.sha256}`
  if (frozen.workingOnly)
    return {
      crop: geometry,
      linear,
      width: working.width,
      height: working.height,
      format: 'hdr-working',
      byteLength: 0,
      sha256: working.sha256,
      placeholderBytes: 0,
      adjustments: frozen.options.adjustments ?? neutralAdjustments,
      settingsRevision: frozen.options.revision,
      appliedCorrections: appliedCorrections(
        frozen.options.metadata.lensProfile,
        frozen.options.settings,
      ),
      renderId: `${hdrSourceVersion(working.hdr!.source)}-${working.sha256}-${suffix}`,
      diagnostics: { backend, adapter, fallback, timings: {} },
    }
  const result = await render({
    ...frozen.options,
    crop: undefined,
    upscaling: undefined,
    detailSharpening: undefined,
    noiseReduction: undefined,
    firstSurface: undefined,
    workingOnly: false,
    prepareLinear: false,
    workingAsset: working,
  })
  signal.throwIfAborted()
  if (result.width !== working.width || result.height !== working.height)
    throw new Error('The cropped preview and working source dimensions disagree.')
  return {
    ...result,
    crop: geometry,
    linear,
    renderId: `${result.renderId}-${suffix}`,
    diagnostics: {
      ...result.diagnostics,
      backend,
      adapter,
      fallback,
      timings: result.diagnostics?.timings ?? {},
    },
  }
}

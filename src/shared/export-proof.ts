import type { FullPreview, LinearAsset } from './contracts'
import { exportFormatLabel, validateCurrentExportOptions, type ExportOptions } from './export'
import { SDR_TARGET, type DisplayTarget } from './hdr'
import { hdrDisplaySupport, type PreviewPreference } from './hdr-display'
import { outputSharpeningMode, type OutputSharpeningMode } from './output-sharpening'
import {
  validateInspectionOptions,
  type InspectionOptions,
  type InspectionResult,
} from './inspection'

export const OUTPUT_PROOF_VERSION = 'decoded-jpeg-proof-v1'
export const HEIC_PROOF_VERSION = 'decoded-heic-proof-v1'
export interface OutputProofRequest {
  preparationId: string
  photoId: string
  options: ExportOptions
  token: string
  inspection?: InspectionOptions
}
export interface OutputProofPipeline {
  retouch?: string
  hdrRetouch?: string
  textureRetouch?: string
  texture?: { stage: string; algorithm: string }
  rendering: string
  codec: string
  display: string
  hdrContent: string
  adjustments: string
  lens: string
  sdrEncoder: string
  crop: { geometry: string; filter: string }
  detail: { stage: string; noiseReduction: string; detailSharpening: string }
  resize: { filter: string }
  outputSharpening: { filter: string; stage: string }
}
export interface OutputProof {
  readonly version: typeof OUTPUT_PROOF_VERSION | typeof HEIC_PROOF_VERSION
  readonly id: string
  readonly identity: string
  readonly photoId: string
  readonly revision: number
  readonly filename: string
  readonly format?: ExportOptions['format']
  readonly output: 'sdr' | 'hdr'
  readonly quality: number
  readonly outputSharpening: OutputSharpeningMode
  readonly width: number
  readonly height: number
  readonly resizeMethod: 'original' | 'lanczos3'
  readonly pixelKey: string
  readonly pipeline: Readonly<OutputProofPipeline>
  readonly primary: FullPreview
  readonly linear?: LinearAsset
}
export interface OutputProofOverview extends Omit<OutputProof, 'primary' | 'linear' | 'id'> {
  readonly overview: {
    width: number
    height: number
    rendition: `SDR overview of decoded ${'JPEG' | 'HEIC'} primary; inspect full resolution in Output preview`
    mimeType: 'image/jpeg'
    byteLength: number
  }
  readonly data: string
}
export interface OutputProofInspection extends InspectionResult {
  /** Complete export settings are independent of each inspection transfer encoding. */
  export: Pick<
    OutputProof,
    | 'version'
    | 'format'
    | 'output'
    | 'quality'
    | 'outputSharpening'
    | 'width'
    | 'height'
    | 'pixelKey'
    | 'pipeline'
  >
}

export function validateOutputProofRequest(value: unknown): OutputProofRequest {
  const request = value as OutputProofRequest
  if (
    !request ||
    typeof request !== 'object' ||
    Array.isArray(request) ||
    Object.keys(request).some(
      (key) => !['preparationId', 'photoId', 'options', 'token', 'inspection'].includes(key),
    ) ||
    ![request.preparationId, request.token].every(
      (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id),
    ) ||
    !/^[a-f0-9]{64}$/.test(request.photoId)
  )
    throw new Error('Invalid output preview request.')
  return {
    ...request,
    options: validateCurrentExportOptions(request.options),
    ...(request.inspection !== undefined
      ? { inspection: validateInspectionOptions(request.inspection) }
      : {}),
  }
}

/** Only changes that require another encode invalidate a proof. Keep property order canonical. */
export function outputProofPixelKey(options: ExportOptions, hdr: boolean): string {
  if (options.output === 'hdr' && !hdr)
    throw new Error(`This photograph does not support HDR ${exportFormatLabel(options.format)}.`)
  const size = options.size
  return JSON.stringify({
    ...(options.format === 'heic' ? { format: options.format } : {}),
    output: options.output === 'sdr' || !hdr ? 'sdr' : 'hdr',
    quality: options.quality,
    outputSharpening: outputSharpeningMode(options),
    size:
      size.mode === 'original'
        ? { mode: 'original' }
        : {
            mode: size.mode,
            ...(size.mode === 'longest'
              ? { edge: size.edge }
              : { width: size.width, height: size.height }),
            method: size.method ?? 'lanczos3',
            allowEnlargement: size.allowEnlargement ?? false,
          },
  })
}

/** A local presentation choice never changes the saved workspace preference. */
export function outputProofDisplayTarget(
  display: DisplayTarget,
  preference: PreviewPreference,
  generation: number,
): DisplayTarget {
  const { capabilities: caps, compositorMode } = display
  const { headroom, unavailable } = hdrDisplaySupport(display)
  const hdr = preference !== 'sdr' && unavailable === null
  return {
    ...SDR_TARGET,
    capabilities: caps,
    compositorMode,
    ...(display.sdrCompatibility && { sdrCompatibility: true }),
    generation,
    requested: preference,
    mode: hdr ? 'hdr' : 'sdr',
    colorSpace: hdr && caps?.p3 ? 'display-p3' : 'srgb',
    peak: hdr ? Math.min(100, headroom!) : 1,
    headroom,
    reason:
      preference === 'sdr'
        ? 'Embedded SDR primary selected.'
        : (unavailable ?? 'Authored HDR output; physical luminance is unverified.'),
  }
}

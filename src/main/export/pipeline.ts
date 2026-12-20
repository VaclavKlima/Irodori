import {
  EXPORT_CODEC_VERSION,
  EXPORT_RENDERING_VERSION,
  type ExportOptions,
} from '../../shared/export'
import { HEIC_CODEC_VERSION } from '../../shared/photo-formats'
import { DISPLAY_RENDERING_VERSION, HDR_CONTENT_VERSION } from '../../shared/display-rendering'
import { ADJUSTMENT_VERSION } from '../../shared/adjustments'
import { LENS_RENDER_VERSION } from '../processing/lens-correction'
import { exportCropPolicy } from './crop-policy'
import { exportDetailPolicy } from './detail-policy'
import { exportResizePolicy } from './resize-policy'
import { exportOutputSharpeningPolicy } from './output-sharpening-policy'
import type { OutputProofPipeline } from '../../shared/export-proof'
import { exportTexturePolicy } from './texture-policy'

export function pipelineForFormat(pipeline: OutputProofPipeline, format: ExportOptions['format']) {
  return format === 'heic'
    ? { ...pipeline, codec: HEIC_CODEC_VERSION, sdrEncoder: `${HEIC_CODEC_VERSION}-srgb` }
    : pipeline
}

export function exportPipeline(): OutputProofPipeline {
  return {
    texture: { ...exportTexturePolicy },
    rendering: EXPORT_RENDERING_VERSION,
    codec: EXPORT_CODEC_VERSION,
    display: DISPLAY_RENDERING_VERSION,
    hdrContent: HDR_CONTENT_VERSION,
    adjustments: ADJUSTMENT_VERSION,
    lens: LENS_RENDER_VERSION,
    sdrEncoder: 'sharp-0.35.6-baseline-444-srgb',
    crop: { ...exportCropPolicy },
    detail: { ...exportDetailPolicy },
    resize: { ...exportResizePolicy },
    outputSharpening: { ...exportOutputSharpeningPolicy },
  }
}

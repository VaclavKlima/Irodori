import type { OutputProofPipeline } from '../../shared/export-proof'
import {
  HDR_RETOUCH_RENDER_VERSION,
  TEXTURE_RETOUCH_RENDER_VERSION,
  RETOUCH_RENDER_VERSION,
  retouchRenderVersion,
} from '../../shared/retouch-render'
import { retouchSourceKind } from '../retouch/eligibility'
import type { ExportRenderJob, ExportSource } from './types'

type RetouchPolicies = Pick<OutputProofPipeline, 'retouch' | 'hdrRetouch' | 'textureRetouch'>

export function retouchExportPolicies(sources: ExportSource[]): RetouchPolicies {
  const policies: RetouchPolicies = {}
  for (const source of sources) {
    if (!source.processing.retouch?.length) continue
    if (source.hdr) policies.hdrRetouch = HDR_RETOUCH_RENDER_VERSION
    else if (source.processing.retouch.some((repair) => repair.texture))
      policies.textureRetouch = TEXTURE_RETOUCH_RENDER_VERSION
    else policies.retouch = RETOUCH_RENDER_VERSION
  }
  return policies
}

export function retouchExportPolicy(source: ExportSource, policies: RetouchPolicies) {
  if (source.processing.retouch?.length)
    return source.hdr
      ? policies.hdrRetouch
      : source.processing.retouch.some((repair) => repair.texture)
        ? policies.textureRetouch
        : policies.retouch
}

export function validateRetouchExportPolicy({ source, retouchPolicy }: ExportRenderJob) {
  const repairs = source.processing.retouch
  if (!repairs?.length) {
    if (retouchPolicy !== undefined && retouchPolicy !== RETOUCH_RENDER_VERSION)
      throw new Error('This Retouch export policy is unsupported. Its files were preserved.')
    return
  }
  const kind = retouchSourceKind(source.path, source.processing)
  const hdrVersion = retouchRenderVersion(repairs) === HDR_RETOUCH_RENDER_VERSION
  if (
    !kind ||
    (kind === 'sony-raw-hdr') !== source.hdr ||
    hdrVersion !== source.hdr ||
    repairs.some((repair) => Boolean(repair.hdr) !== hdrVersion)
  )
    throw new Error('The frozen Retouch repairs do not match the export source.')
  if (retouchPolicy !== retouchRenderVersion(repairs))
    throw new Error('This Retouch export policy is unsupported. Its files were preserved.')
}

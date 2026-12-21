import { authoredGainMap, type ProcessingOptions } from '../../shared/lens'
import type { RetouchSourceKind } from '../../shared/retouch'

export const retouchSourceRequirement =
  'Retouch requires an opaque SDR JPEG or PNG, or a supported single Sony RAW.'

export function retouchSourceKind(
  path: string,
  { metadata, processing }: Pick<ProcessingOptions, 'metadata' | 'processing'>,
): RetouchSourceKind | undefined {
  if (metadata.mergeMaster) return
  if (processing === 'hdr-v1') {
    return metadata.hdrEligible && !authoredGainMap(metadata) && /\.arw$/i.test(path)
      ? 'sony-raw-hdr'
      : undefined
  }
  if (
    !metadata.hdrEligible &&
    authoredGainMap(metadata)?.state !== 'supported' &&
    /\.(jpe?g|png)$/i.test(path)
  )
    return 'sdr-raster'
}

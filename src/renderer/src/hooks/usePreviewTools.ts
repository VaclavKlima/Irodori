import type { HdrStatistics, HdrAnalysisDomain } from '../../../shared/hdr-statistics'
import { useCallback, useMemo, useState } from 'react'
import type { ImageStatistics } from '../../../shared/statistics'
export type ComparisonMode = 'after' | 'before' | 'split'
export interface PreviewToolsState {
  hdr: boolean
  domain: HdrAnalysisDomain
  hdrOverlay: number
  hdrRanges: boolean
  mode: ComparisonMode
  shadows: boolean
  highlights: boolean
  hover: 'shadows' | 'highlights' | null
  analysis?: ImageStatistics | HdrStatistics
  previewHistogram?: import('../../../shared/rgb-histogram').RgbHistogram
  fitEditSerial?: number
  previewTargetGeneration?: number
  fitSource?: Omit<import('../../../shared/edited-view').FitEditIntent, 'serial'>
  analysisPending?: boolean
  analysisError?: string
  clippingError?: string
}
const initial: PreviewToolsState = {
  hdr: false,
  domain: 'content-hdr',
  hdrOverlay: 0,
  hdrRanges: false,
  mode: 'after',
  shadows: false,
  highlights: false,
  hover: null,
}
export function usePreviewTools(photoId: string | undefined) {
  const [stored, setStored] = useState<{ id?: string; value: PreviewToolsState }>({
    value: initial,
  })
  const value = stored.id === photoId ? stored.value : initial
  const update = useCallback(
    (patch: Partial<PreviewToolsState>) => {
      setStored((previous) => ({
        id: photoId,
        value: { ...(previous.id === photoId ? previous.value : initial), ...patch },
      }))
    },
    [photoId],
  )
  const analyze = useCallback(
    (analysis?: ImageStatistics | HdrStatistics) =>
      update({
        analysis,
        ...(analysis && { previewHistogram: undefined, fitEditSerial: undefined }),
      }),
    [update],
  )
  return useMemo(() => ({ ...value, update, analyze }), [value, update, analyze])
}
export type PreviewTools = ReturnType<typeof usePreviewTools>

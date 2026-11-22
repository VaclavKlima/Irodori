import { mapCropAffine } from '../../shared/crop'
import {
  INSPECTION_PAIR_LIMIT,
  resolveInspectionRegion,
  type InspectionBounds,
  type InspectionOptions,
  type PreviewContext,
} from '../../shared/inspection'
import { identityMaskGeometry, maskOutputSize } from '../../shared/mask-geometry'
import type { RetouchBounds } from '../../shared/retouch'
import type { RetouchRenderRepair } from '../../shared/retouch-render'
import type { ExportSource } from '../export/types'
import { retouchCompositeRegion } from '../gpu/retouch'
import type { AgentPhotoPreviews } from './photo-previews'

function repairRegion(bounds: RetouchBounds, context: PreviewContext): InspectionBounds {
  const { crop, ...uncropped } =
    context.geometry ?? identityMaskGeometry(context.width, context.height)
  const size = maskOutputSize(uncropped)
  const frame = retouchCompositeRegion(bounds, size.width, size.height, uncropped)
  const right = frame.x + frame.width
  const bottom = frame.y + frame.height
  const points = [
    { x: frame.x, y: frame.y },
    { x: right, y: frame.y },
    { x: frame.x, y: bottom },
    { x: right, y: bottom },
  ].map((point) => (crop ? mapCropAffine(crop.sourceToOutput, point) : point))
  const x = Math.max(0, Math.floor(Math.min(...points.map((point) => point.x))))
  const y = Math.max(0, Math.floor(Math.min(...points.map((point) => point.y))))
  const width = Math.min(context.width, Math.ceil(Math.max(...points.map((point) => point.x)))) - x
  const height =
    Math.min(context.height, Math.ceil(Math.max(...points.map((point) => point.y)))) - y
  if (width <= 0 || height <= 0) throw new Error('The Retouch repair is outside the edited frame.')
  return { x, y, width, height }
}

/** Use the same matched, export-quality SDR inspection pipeline for both draft states. */
export async function inspectConsoleRetouch(
  previews: AgentPhotoPreviews,
  source: ExportSource,
  repairs: RetouchRenderRepair[],
  bounds: RetouchBounds,
  requested: InspectionBounds | undefined,
  signal: AbortSignal,
  validate: () => Promise<void>,
) {
  const context = await previews.contextFrozen(source, signal, validate)
  const repair = repairRegion(bounds, context)
  if (
    requested !== undefined &&
    (!requested ||
      typeof requested !== 'object' ||
      Array.isArray(requested) ||
      Object.keys(requested).some((key) => !['x', 'y', 'width', 'height'].includes(key)))
  )
    throw new Error('Use an integer native region in the edited photograph.')
  const region = resolveInspectionRegion(
    { ...(requested ?? repair), units: 'pixels', gridIdentity: context.gridIdentity },
    context,
  )
  if (
    region.x >= repair.x + repair.width ||
    region.y >= repair.y + repair.height ||
    region.x + region.width <= repair.x ||
    region.y + region.height <= repair.y
  )
    throw new Error('The inspection region must overlap the repair.')
  const options: InspectionOptions = {
    resolutionPercent: 100,
    region: { ...region, units: 'pixels', gridIdentity: context.gridIdentity },
    encoding:
      region.width * region.height <= 1_500_000
        ? { format: 'png' }
        : { format: 'jpeg', quality: 88 },
  }
  const current = (await previews.inspectFrozen(source, options, signal, validate)).members[0]
  const draft = { ...source, processing: { ...source.processing, retouch: repairs } }
  const candidate = (
    await previews.inspectFrozen(draft, options, signal, validate, Buffer.byteLength(current.data))
  ).members[0]
  if (
    current.gridIdentity !== context.gridIdentity ||
    candidate.gridIdentity !== context.gridIdentity ||
    current.width !== region.width ||
    current.height !== region.height ||
    candidate.width !== region.width ||
    candidate.height !== region.height ||
    current.byteLength + candidate.byteLength > INSPECTION_PAIR_LIMIT
  )
    throw new Error('Retouch review requires two complete native-size images on the same grid.')
  if (requested === undefined && current.data === candidate.data)
    throw new Error('The generated repair did not visibly change the inspected pixels.')
  return {
    gridIdentity: context.gridIdentity,
    region,
    members: [
      { ...current, label: 'current', comparison: 'current committed edit' },
      { ...candidate, label: 'candidate', comparison: 'unapplied Retouch candidate' },
    ],
  }
}

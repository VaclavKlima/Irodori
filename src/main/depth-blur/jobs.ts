import type { CropAdmission } from '../../shared/crop-resources'
import type { DepthBase, DepthRender } from '../../shared/depth-blur'
import type { InspectionBounds } from '../../shared/inspection'
import type { MaskGeometry } from '../../shared/mask-geometry'
export interface DepthModelJob {
  kind: 'generate'
  path: string
  width: number
  height: number
  sourceHash: string
}
export interface DepthMapJob {
  kind: 'map' | 'sample'
  render: DepthRender
  geometry: MaskGeometry
  bounds: InspectionBounds
  width: number
  height: number
  admission: CropAdmission
  overlay?: string
}
export type DepthJob = DepthModelJob | DepthMapJob
export type DepthModelResult = { base: DepthBase; words: string }

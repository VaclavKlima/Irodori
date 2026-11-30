import type { InspectionBounds } from './inspection'
import type { MaskGeometry } from './mask-geometry'

export const DEPTH_MODEL = 'depth-anything-v2-small-700-f32-v1'
export const depthStyles = ['soft', 'round', 'six-blade', 'motion'] as const
export const depthModes = ['add', 'subtract', 'sampled', 'restore'] as const
export const depthViews = ['photo', 'map', 'overlay'] as const
export type DepthView = (typeof depthViews)[number]
export interface DepthControls {
  far: number
  near: number
  foreground: number
  background: number
  style: (typeof depthStyles)[number]
  angle: number
}
export const defaultDepthControls: DepthControls = {
  far: 40,
  near: 60,
  foreground: 0,
  background: 0,
  style: 'round',
  angle: 0,
}
export interface DepthPoint {
  x: number
  y: number
}
export interface DepthStroke {
  id: string
  mode: (typeof depthModes)[number]
  /** Brush diameter in native canonical photograph pixels. */
  size: number
  feather: number
  strength: number
  sampled?: number
  points: DepthPoint[]
}
export interface DepthBase {
  model: typeof DEPTH_MODEL
  hash: string
  sourceHash: string
  width: number
  height: number
  photoWidth: number
  photoHeight: number
}
export interface DepthEdit {
  version: 1
  base: DepthBase
  strokes: DepthStroke[]
  controls: DepthControls
}
export interface DepthRender {
  edit: DepthEdit
  words: string
}
/** Only the visible Editor surface receives this bounded, path-free snapshot. */
export interface DepthSurfaceSnapshot {
  generation: number
  edit: DepthEdit
  geometry: MaskGeometry
  words?: string
}
export interface DepthTarget {
  photoId: string
  expectedRevision: number
  draftId: string
  gridIdentity: string
  generation: number
}
export interface DepthDraft extends DepthTarget {
  width: number
  height: number
  controls: DepthControls
  canUndo: boolean
  canRedo: boolean
  view: DepthView
  owner: 'editor' | 'console'
}
export type DepthAction =
  | { kind: 'draw'; stroke: DepthStroke }
  | { kind: 'undo' | 'redo' | 'apply' | 'cancel' }
  | { kind: 'controls'; controls: DepthControls }
  | { kind: 'sample' | 'focus'; point: DepthPoint }
  | { kind: 'show'; view: DepthView }
  | { kind: 'inspect'; view: DepthView; bounds?: InspectionBounds; maxEdge?: number }
export interface DepthImage {
  width: number
  height: number
  bounds: InspectionBounds
  data: string
}
export interface DepthReply {
  draft?: DepthDraft
  depth?: number
  image?: DepthImage
  revision?: number
  photoId?: string
}
export const depthLimits = {
  strokes: 256,
  pointsPerStroke: 4096,
  totalPoints: 65536,
  imagePixels: 32_000_000,
  imageSide: 8192,
} as const
const range = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
export const validDepthId = (v: unknown) =>
  typeof v === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(v)
function onlyFields(value: object, allowed: readonly string[]) {
  return Object.keys(value).every((key) => allowed.includes(key))
}
export function validateDepthControls(c: DepthControls) {
  if (
    !c ||
    !onlyFields(c, ['far', 'near', 'foreground', 'background', 'style', 'angle']) ||
    ![c.far, c.near, c.foreground, c.background].every((v) => range(v, 0, 100)) ||
    c.far > c.near ||
    !depthStyles.includes(c.style) ||
    !range(c.angle, -180, 180)
  )
    throw new Error('Invalid depth focus range or blur controls.')
}
export function validateDepthPoint(p: DepthPoint, w: number, h: number) {
  if (!p || !onlyFields(p, ['x', 'y']) || !range(p.x, 0, w) || !range(p.y, 0, h))
    throw new Error('The depth point is outside the photograph.')
}
export function validateDepthStroke(s: DepthStroke, w: number, h: number) {
  if (
    !s ||
    !onlyFields(s, ['id', 'mode', 'size', 'feather', 'strength', 'sampled', 'points']) ||
    !validDepthId(s.id) ||
    !depthModes.includes(s.mode) ||
    !range(s.size, 0.5, 2048) ||
    !range(s.feather, 0, 100) ||
    !range(s.strength, 0, 100) ||
    (s.mode === 'sampled' ? !range(s.sampled, 0, 100) : s.sampled !== undefined) ||
    !Array.isArray(s.points) ||
    !s.points.length ||
    s.points.length > depthLimits.pointsPerStroke
  )
    throw new Error('Invalid depth brush or freehand path.')
  for (const p of s.points) validateDepthPoint(p, w, h)
}
export function validateDepthEdit(e: DepthEdit) {
  const b = e?.base
  if (
    e?.version !== 1 ||
    !onlyFields(e, ['version', 'base', 'strokes', 'controls']) ||
    b?.model !== DEPTH_MODEL ||
    !onlyFields(b, [
      'model',
      'hash',
      'sourceHash',
      'width',
      'height',
      'photoWidth',
      'photoHeight',
    ]) ||
    !/^[0-9a-f]{64}$/.test(b.hash) ||
    !/^[0-9a-f]{64}$/.test(b.sourceHash) ||
    ![b.width, b.height].every((n) => Number.isInteger(n) && range(n, 1, 700)) ||
    ![b.photoWidth, b.photoHeight].every(
      (n) => Number.isSafeInteger(n) && range(n, 1, depthLimits.imageSide),
    ) ||
    b.photoWidth * b.photoHeight > depthLimits.imagePixels ||
    !Array.isArray(e.strokes) ||
    e.strokes.length > depthLimits.strokes
  )
    throw new Error('Invalid saved depth map.')
  validateDepthControls(e.controls)
  const ids = new Set<string>()
  let count = 0
  for (const s of e.strokes) {
    validateDepthStroke(s, b.photoWidth, b.photoHeight)
    count += s.points.length
    if (ids.has(s.id) || count > depthLimits.totalPoints)
      throw new Error('The depth correction path limit was exceeded or a stroke ID was repeated.')
    ids.add(s.id)
  }
}
export function activeDepth(e?: DepthEdit) {
  return !!e && (e.controls.foreground > 0 || e.controls.background > 0)
}

import type { RetouchTextureRecipe } from './retouch-texture'
import { REC2020_TO_SRGB, type RGB } from './hdr'
import { retouchLimits, type RetouchBounds } from './retouch'

export const RETOUCH_RENDER_VERSION = 'linear-srgb-retouch-v1'
export const TEXTURE_RETOUCH_RENDER_VERSION = 'linear-srgb-retouch-texture-v1'
export const HDR_RETOUCH_RENDER_VERSION = 'scene-linear-rec2020-retouch-v1'
export const HDR_RETOUCH_KNEE = 0.18
export const HDR_RETOUCH_MAX_PEAK = 32
export const RETOUCH_COLOR_MATCH_VERSION = 'retouch-color-match-v1'
export const RETOUCH_SDR_SEAM_VERSION = 'retouch-sdr-seam-v1'
export const RETOUCH_SEAM_GRID_LIMIT = 128
/** Maximum offset in 8-bit sRGB code values. Byte 128 represents zero. */
export const RETOUCH_SEAM_OFFSET_LIMIT = 48
export const RETOUCH_COLOR_MATCH_MAX_ANCHORS = 9
export const RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS = 12
export const RETOUCH_EDGE_COLOR_MATCH_GAIN_MIN = 0.67
export const RETOUCH_EDGE_COLOR_MATCH_GAIN_MAX = 1.5
export const RETOUCH_EDGE_COLOR_MATCH_SPATIAL_RADIUS_MIN = 0.025
export const RETOUCH_EDGE_COLOR_MATCH_SPATIAL_RADIUS_MAX = 0.25

export type RetouchSourceDomain = 'linear-srgb' | 'scene-linear-rec2020'

/** Reversible brightness mapping between the disclosed SDR context and the scene grid. */
export interface HdrRetouchMapping {
  readonly version: typeof HDR_RETOUCH_RENDER_VERSION
  readonly peak: number
}

export interface RetouchColorMatchAnchor {
  /** Position in the canonical patch extent. */
  readonly x: number
  readonly y: number
  readonly gain: readonly [number, number, number]
  /** Scene-linear log luminance and normalized red and blue shares. */
  readonly color: readonly [number, number, number]
  readonly radius: readonly [number, number, number]
}

export interface RetouchEdgeColorMatchAnchor extends RetouchColorMatchAnchor {
  /** Falloff ends at this distance in the normalized canonical patch. */
  readonly spatialRadius: number
}

/** Local color support stays with the accepted patch and its original scene domain. */
export interface RetouchAnchorColorMatch {
  readonly version: typeof RETOUCH_COLOR_MATCH_VERSION
  readonly anchors: readonly RetouchColorMatchAnchor[]
  readonly edgeAnchors?: readonly RetouchEdgeColorMatchAnchor[]
}

export interface RetouchSdrSeamMatch {
  readonly version: typeof RETOUCH_SDR_SEAM_VERSION
  readonly contrast: number
  /** Cell centers span the canonical crop. Only cells needed by coverage are stored. */
  readonly side: number
  readonly bounds: readonly [number, number, number, number]
  readonly offsets: string
}

export type RetouchColorMatch = RetouchAnchorColorMatch | RetouchSdrSeamMatch

function bounded(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function triple(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) && value.length === 3 && [0, 1, 2].every((i) => Number.isFinite(value[i]))
  )
}

function validColorMatchAnchor(value: unknown, edge: boolean) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== (edge ? 6 : 5) ||
    !['x', 'y', 'gain', 'color', 'radius'].every((key) => Object.hasOwn(value, key))
  )
    return false
  const anchor = value as RetouchEdgeColorMatchAnchor
  const gainMin = edge ? RETOUCH_EDGE_COLOR_MATCH_GAIN_MIN : 0.4
  const gainMax = edge ? RETOUCH_EDGE_COLOR_MATCH_GAIN_MAX : 2.5
  return (
    bounded(anchor.x, 0, 1) &&
    bounded(anchor.y, 0, 1) &&
    triple(anchor.gain) &&
    anchor.gain.every((gain) => bounded(gain, gainMin, gainMax)) &&
    triple(anchor.color) &&
    bounded(anchor.color[0], -20, 5) &&
    bounded(anchor.color[1], 0, 1) &&
    bounded(anchor.color[2], 0, 1) &&
    anchor.color[1] + anchor.color[2] <= 1 + 1e-6 &&
    triple(anchor.radius) &&
    bounded(anchor.radius[0], 0.04, 4) &&
    bounded(anchor.radius[1], 0.002, 1) &&
    bounded(anchor.radius[2], 0.002, 1) &&
    (!edge ||
      (Object.hasOwn(anchor, 'spatialRadius') &&
        bounded(
          anchor.spatialRadius,
          RETOUCH_EDGE_COLOR_MATCH_SPATIAL_RADIUS_MIN,
          RETOUCH_EDGE_COLOR_MATCH_SPATIAL_RADIUS_MAX,
        )))
  )
}

export function validateRetouchColorMatch(
  value: unknown,
  hdr?: HdrRetouchMapping,
): asserts value is RetouchColorMatch {
  const invalid = 'Invalid Retouch surrounding color match.'
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Object.hasOwn(value, 'version')
  )
    throw new Error(invalid)
  const recipe = value as RetouchColorMatch
  if (recipe.version === RETOUCH_SDR_SEAM_VERSION) {
    if (
      hdr ||
      Object.keys(recipe).length !== 5 ||
      !bounded(recipe.contrast, 0.5, 1) ||
      !Number.isSafeInteger(recipe.side) ||
      !bounded(recipe.side, 2, RETOUCH_SEAM_GRID_LIMIT) ||
      !Array.isArray(recipe.bounds) ||
      recipe.bounds.length !== 4 ||
      !Array.from(recipe.bounds).every(Number.isSafeInteger)
    )
      throw new Error(invalid)
    const [x, y, width, height] = recipe.bounds
    if (
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > recipe.side ||
      y + height > recipe.side ||
      typeof recipe.offsets !== 'string' ||
      recipe.offsets.length !== 4 * width * height ||
      /[^A-Za-z0-9+/]/.test(recipe.offsets)
    )
      throw new Error(invalid)
    return
  }
  const hasEdgeAnchors = Object.hasOwn(recipe, 'edgeAnchors')
  if (
    Object.keys(recipe).length !== (hasEdgeAnchors ? 3 : 2) ||
    recipe.version !== RETOUCH_COLOR_MATCH_VERSION ||
    !Array.isArray(recipe.anchors) ||
    !recipe.anchors.length ||
    recipe.anchors.length > RETOUCH_COLOR_MATCH_MAX_ANCHORS ||
    !Array.from(recipe.anchors).every((anchor) => validColorMatchAnchor(anchor, false)) ||
    (hasEdgeAnchors &&
      (!Array.isArray(recipe.edgeAnchors) ||
        !recipe.edgeAnchors.length ||
        recipe.edgeAnchors.length > RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS ||
        !Array.from(recipe.edgeAnchors).every((anchor) => validColorMatchAnchor(anchor, true))))
  )
    throw new Error(invalid)
}

export function createHdrRetouchMapping(maximum: number): HdrRetouchMapping {
  if (!Number.isFinite(maximum) || maximum < 0) throw new Error('Invalid Retouch scene maximum.')
  return {
    version: HDR_RETOUCH_RENDER_VERSION,
    peak: Math.fround(Math.min(HDR_RETOUCH_MAX_PEAK, Math.max(1, maximum))),
  }
}

export function validateHdrRetouchMapping(value: unknown): asserts value is HdrRetouchMapping {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, 'version') ||
    !Object.hasOwn(value, 'peak')
  )
    throw new Error('Invalid HDR Retouch mapping.')
  const mapping = value as HdrRetouchMapping
  if (
    mapping.version !== HDR_RETOUCH_RENDER_VERSION ||
    !Number.isFinite(mapping.peak) ||
    mapping.peak < 1 ||
    mapping.peak > HDR_RETOUCH_MAX_PEAK ||
    Math.fround(mapping.peak) !== mapping.peak
  )
    throw new Error('Unsupported HDR Retouch mapping.')
}

/** The generation context is in SDR sRGB. Only its out-of-gamut negative channels are clipped. */
export function retouchContextLinearSrgb(r: number, g: number, b: number): RGB {
  const rgb = REC2020_TO_SRGB
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
    throw new Error('The Retouch scene crop has invalid pixels.')
  return [
    Math.max(0, rgb[0] * r + rgb[1] * g + rgb[2] * b),
    Math.max(0, rgb[3] * r + rgb[4] * g + rgb[5] * b),
    Math.max(0, rgb[6] * r + rgb[7] * g + rgb[8] * b),
  ]
}

export function hdrRetouchLogRange({ peak }: HdrRetouchMapping) {
  return Math.log1p(peak / HDR_RETOUCH_KNEE)
}

export function encodeHdrRetouchContext(
  rgb: Readonly<RGB>,
  mapping: HdrRetouchMapping,
  logRange = hdrRetouchLogRange(mapping),
): RGB {
  const peak = Math.max(...rgb)
  if (peak === 0) return [0, 0, 0]
  const scale = Math.log1p(Math.min(peak, mapping.peak) / HDR_RETOUCH_KNEE) / (peak * logRange)
  const channel = (value: number) => {
    const linear = Math.min(1, value * scale)
    const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055
    return Math.round(255 * encoded)
  }
  return [channel(rgb[0]), channel(rgb[1]), channel(rgb[2])]
}

/** Main-owned immutable content references. Coverage already includes Protect precedence. */
export interface RetouchRenderRepair {
  readonly bounds: Readonly<RetouchBounds>
  readonly patch: { readonly path: string; readonly sha256: string }
  readonly coverage: { readonly path: string; readonly sha256: string }
  readonly texture?: {
    readonly path: string
    readonly sha256: string
    readonly recipe: RetouchTextureRecipe
  }
  readonly hdr?: HdrRetouchMapping
  readonly colorMatch?: RetouchColorMatch
  /** Square disclosed to the provider for a larger repair. Native repairs omit it. */
  readonly providerSide?: number
}

/** The returned edge is the minimum candidate size recorded at approval. */
export function validateRetouchProviderSide(nativeSide: number, providerSide?: number): number {
  if (
    !Number.isSafeInteger(nativeSide) ||
    nativeSide < 1 ||
    nativeSide > retouchLimits.nativeContextSide
  )
    throw new Error('Invalid native Retouch patch size.')
  if (
    nativeSide <= retouchLimits.contextSide
      ? providerSide !== undefined
      : providerSide !== retouchLimits.contextSide
  )
    throw new Error('The Retouch input size does not match the saved placement.')
  return providerSide ?? nativeSide
}

export function retouchRenderVersion(repairs?: readonly RetouchRenderRepair[]) {
  return repairs?.length
    ? repairs[0].hdr
      ? HDR_RETOUCH_RENDER_VERSION
      : repairs.some((repair) => repair.texture)
        ? TEXTURE_RETOUCH_RENDER_VERSION
        : RETOUCH_RENDER_VERSION
    : undefined
}

function colorMatchIdentity(match: RetouchColorMatch) {
  if (match.version === RETOUCH_SDR_SEAM_VERSION)
    return [match.version, Math.fround(match.contrast), match.side, ...match.bounds, match.offsets]
  return [
    match.version,
    match.anchors.map(({ x, y, gain, color, radius }) =>
      [x, y, ...gain, ...color, ...radius].map(Math.fround),
    ),
    ...(match.edgeAnchors
      ? [
          match.edgeAnchors.map(({ x, y, gain, color, radius, spatialRadius }) =>
            [x, y, ...gain, ...color, ...radius, spatialRadius].map(Math.fround),
          ),
        ]
      : []),
  ]
}

/** Preserve existing identities when every repair is hidden or the photo has no repairs. */
export function retouchPixelIdentity(repairs?: readonly RetouchRenderRepair[]) {
  if (!repairs?.length) return []
  return [
    retouchRenderVersion(repairs),
    ...(!repairs[0].hdr ? ['sdr-white-endpoint-v2'] : []),
    repairs.map(({ bounds, patch, coverage, hdr, providerSide, colorMatch, texture }) => [
      bounds.x,
      bounds.y,
      bounds.size,
      patch.sha256,
      coverage.sha256,
      ...(hdr ? [hdr.peak] : []),
      ...(providerSide === undefined ? [] : [providerSide]),
      ...(colorMatch ? [colorMatchIdentity(colorMatch)] : []),
      ...(texture
        ? [
            [
              'native-texture',
              texture.recipe.version,
              texture.sha256,
              texture.recipe.target,
              texture.recipe.donor,
              texture.recipe.slope,
              texture.recipe.leftBias,
              texture.recipe.rightBias,
            ],
          ]
        : []),
    ]),
  ]
}

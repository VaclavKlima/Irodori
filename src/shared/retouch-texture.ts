import { retouchLimits, type RetouchBounds } from './retouch'

export type TextureRect = [x: number, y: number, width: number, height: number]
export interface TextureSuggestion {
  target: [number, number][]
  donor: TextureRect
  slope: number
}
export interface RetouchTextureRecipe extends TextureSuggestion {
  version: 1
  leftBias: [number, number, number]
  rightBias: [number, number, number]
}

export function textureRect(value: unknown, width: number, height: number): value is TextureRect {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(Number.isSafeInteger) &&
    value[0] >= 0 &&
    value[1] >= 0 &&
    value[2] > 0 &&
    value[3] > 0 &&
    value[0] + value[2] <= width &&
    value[1] + value[3] <= height
  )
}

export function textureExtent(target: TextureSuggestion['target']): TextureRect {
  const xs = target.map(([x]) => x),
    ys = target.map(([, y]) => y)
  const x = Math.min(...xs),
    y = Math.min(...ys)
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y]
}

export function validateTextureSuggestion(
  value: TextureSuggestion,
  width: number,
  height: number,
  bounds: RetouchBounds,
) {
  if (
    !value ||
    !Array.isArray(value.target) ||
    value.target.length < 3 ||
    value.target.length > 16 ||
    !value.target.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every(Number.isSafeInteger) &&
        p[0] >= 0 &&
        p[0] <= width &&
        p[1] >= 0 &&
        p[1] <= height,
    ) ||
    !textureRect(value.donor, width, height) ||
    value.donor.slice(2).some((n) => n < 3 || n > retouchLimits.nativeContextSide) ||
    !Number.isFinite(value.slope) ||
    Math.abs(value.slope) > 1
  )
    throw new Error(
      'Choose a native target polygon, a clean source rectangle and a surface slope between −1 and 1.',
    )
  const [x, y, w, h] = textureExtent(value.target)
  if (
    !w ||
    !h ||
    w > retouchLimits.nativeContextSide ||
    h > retouchLimits.nativeContextSide ||
    x >= bounds.x + bounds.size ||
    y >= bounds.y + bounds.size ||
    x + w <= bounds.x ||
    y + h <= bounds.y
  )
    throw new Error('Choose a bounded texture target overlapping the repair.')
}

export function validateTextureRecipe(
  recipe: RetouchTextureRecipe,
  width: number,
  height: number,
  bounds: RetouchBounds,
) {
  validateTextureSuggestion(recipe, width, height, bounds)
  if (
    recipe.version !== 1 ||
    ![recipe.leftBias, recipe.rightBias].every(
      (b) =>
        Array.isArray(b) &&
        b.length === 3 &&
        b.every((n) => Number.isFinite(n) && Math.abs(n) <= 32),
    )
  )
    throw new Error('Unsupported Retouch texture recipe.')
}

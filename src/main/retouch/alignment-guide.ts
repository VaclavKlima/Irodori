import type { RetouchAlignmentGuide, RetouchBounds } from '../../shared/retouch'

const lineRadius = 1.5

/** Draw only into existing effective coverage on the exact grid sent to the provider. */
export function paintRetouchAlignmentGuides(
  rgb: Uint8Array,
  side: number,
  { width, height, bounds }: { width: number; height: number; bounds: RetouchBounds },
  lines: readonly RetouchAlignmentGuide[],
): boolean {
  const scale = side / bounds.size
  let visible = false
  for (const { from, to } of lines) {
    const x = (from.x * width - bounds.x) * scale
    const y = (from.y * height - bounds.y) * scale
    const dx = (to.x - from.x) * width * scale
    const dy = (to.y - from.y) * height * scale
    const lengthSquared = dx * dx + dy * dy
    if (!lengthSquared) continue
    // Scan the dominant axis so even a long diagonal visits only a narrow band.
    const steep = Math.abs(dy) > Math.abs(dx)
    const a = steep ? y : x
    const b = steep ? x : y
    const da = steep ? dy : dx
    const db = steep ? dx : dy
    const first = Math.max(0, Math.ceil(Math.min(a, a + da) - lineRadius - 0.5))
    const last = Math.min(side - 1, Math.floor(Math.max(a, a + da) + lineRadius - 0.5))
    const band = lineRadius * Math.SQRT2
    for (let row = first; row <= last; row++) {
      const u = row + 0.5 - a
      const center = b + (u * db) / da
      const left = Math.max(0, Math.ceil(center - band - 0.5))
      const right = Math.min(side - 1, Math.floor(center + band - 0.5))
      for (let column = left; column <= right; column++) {
        const v = column + 0.5 - b
        const t = Math.max(0, Math.min(1, (u * da + v * db) / lengthSquared))
        if ((u - t * da) ** 2 + (v - t * db) ** 2 > lineRadius ** 2) continue
        const index = 3 * (steep ? row * side + column : column * side + row)
        if (!rgb[index]) continue
        rgb[index + 2] = rgb[index]
        visible = true
      }
    }
  }
  return visible
}

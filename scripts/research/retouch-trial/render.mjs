import assert from 'node:assert/strict'
import { rect } from './frames.mjs'

const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const median = (a) => a.toSorted((x, y) => x - y)[a.length >> 1] ?? 0
const clean = (f, x, y) =>
  x >= 0 &&
  y >= 0 &&
  x < f.width &&
  y < f.height &&
  !f.coverage[y * f.width + x] &&
  !f.protect[y * f.width + x]
const at = (line, x) => line[1] + ((x - line[0]) * (line[3] - line[1])) / (line[2] - line[0])
const blend = (a, b, t) => a + (b - a) * t
const smooth = (t) => {
  const v = clamp(t, 0, 1)
  return v * v * (3 - 2 * v)
}

function polygonWeight(points, x, y) {
  let inside = false,
    nearest = Infinity
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i],
      [bx, by] = points[j],
      dx = bx - ax,
      dy = by - ay
    if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    nearest = Math.min(nearest, (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2)
  }
  return inside ? smooth(Math.sqrt(nearest) / 5) : 0
}

// Snap only to a local visible contrast transition near each indicated endpoint.
function snap(f, line) {
  assert(
    Array.isArray(line) && line.length === 4 && line.every(Number.isSafeInteger),
    'An edge needs four integer coordinates.',
  )
  const [x, y, u, v] = line
  assert(
    u - x >= 8 && clean(f, x, y) && clean(f, u, v),
    'Both endpoints must be clean and ordered left to right. Check ' + JSON.stringify(line) + '.',
  )
  const luma = (i) =>
    0.213 * f.source[i * 3] + 0.715 * f.source[i * 3 + 1] + 0.072 * f.source[i * 3 + 2]
  const endpoint = (cx, cy) => {
    let best = 0,
      result = cy
    for (let d = -8; d <= 8; d++) {
      let gradient = 0,
        count = 0
      for (let dx = -2; dx <= 2; dx++) {
        const a = cx + dx,
          b = cy + d
        if (!clean(f, a, b - 2) || !clean(f, a, b + 2)) continue
        gradient += luma((b + 2) * f.width + a) - luma((b - 2) * f.width + a)
        count++
      }
      const score = Math.abs(gradient) / (count || 1) - Math.abs(d) * 0.9
      if (count >= 3 && score > best) {
        best = score
        result = cy + d
      }
    }
    return result
  }
  assert(
    Array.from({ length: 127 }, (_, i) => (i + 1) / 128).some((t) => {
      const i = Math.round(blend(y, v, t)) * f.width + Math.round(blend(x, u, t))
      return f.coverage[i] && f.protect[i] !== 255
    }),
    'The edge pair must span interrupted repair pixels. Check ' + JSON.stringify(line) + '.',
  )
  return [x, endpoint(x, y), u, endpoint(u, v)]
}

function buildRegion(f, region) {
  const { target, donor, slope = 0, bands = [] } = region
  assert(
    Array.isArray(target) && target.length >= 3 && target.length <= 16,
    'Use 3 to 16 polygon vertices.',
  )
  for (const p of target)
    assert(
      Array.isArray(p) &&
        p.length === 2 &&
        p.every(Number.isSafeInteger) &&
        p[0] >= 0 &&
        p[0] <= f.width &&
        p[1] >= 0 &&
        p[1] <= f.height,
      'Target vertex outside the frame.',
    )
  const xs = target.map((p) => p[0]),
    ys = target.map((p) => p[1])
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  assert(right > left && bottom > top, 'Empty target polygon.')
  const box = rect(donor, f.width, f.height)
  assert(box.width >= 3 && box.height >= 3, 'Select a larger donor.')
  for (let y = box.top; y < box.top + box.height; y++)
    for (let x = box.left; x < box.left + box.width; x++)
      if (!clean(f, x, y))
        throw Error(
          'Donor rectangle crosses repair or Protect at [' +
            x +
            ',' +
            y +
            ']. Inspect the mask and choose a clean rectangle.',
        )
  assert(
    Number.isFinite(slope) && Math.abs(slope) <= 1 && Array.isArray(bands) && bands.length <= 12,
    'Invalid surface slope or band count.',
  )
  const lines = bands.flatMap((b) => [snap(f, b.top), snap(f, b.bottom)])
  for (const x of [left, right - 1, box.left, box.left + box.width - 1]) {
    for (let i = 1; i < lines.length; i++)
      assert(
        at(lines[i], x) > at(lines[i - 1], x) + 1,
        'Stripe edges must remain ordered with positive band and gap width.',
      )
  }
  const reflect = (value, size) => {
    const end = size - 1,
      phase = ((value % (2 * end)) + 2 * end) % (2 * end)
    return end - Math.abs(end - phase)
  }
  const dx = box.left + (box.width - 1) / 2 - (left + right - 1) / 2
  const dy = box.top + (box.height - 1) / 2 - (top + bottom - 1) / 2
  const sample = (x, y) => {
    const sx = box.left + reflect(x + dx - box.left, box.width)
    let sy,
      material = 0
    if (lines.length) {
      // Map each paint band and asphalt gap separately between its measured boundaries.
      let upper = 0
      while (upper < lines.length && y >= at(lines[upper], x)) upper++
      if (!upper || upper === lines.length) return null
      const a = lines[upper - 1],
        b = lines[upper]
      const t = (y - at(a, x)) / (at(b, x) - at(a, x))
      sy = blend(at(a, sx), at(b, sx), t)
      if (sy < box.top || sy > box.top + box.height - 1) return null
      material = upper
    } else sy = box.top + reflect(y + dy + (sx - x - dx) * slope - box.top, box.height)
    const ix = Math.floor(sx),
      iy = Math.floor(sy),
      fx = sx - ix,
      fy = sy - iy
    const nx = Math.min(ix + 1, box.left + box.width - 1),
      ny = Math.min(iy + 1, box.top + box.height - 1)
    const value = (x, y, c) => f.source[(y * f.width + x) * 3 + c]
    const color = [0, 1, 2].map((c) =>
      blend(
        blend(value(ix, iy, c), value(nx, iy, c), fx),
        blend(value(ix, ny, c), value(nx, ny, c), fx),
        fy,
      ),
    )
    return { color, material }
  }
  // Estimate color drift on intact aligned pixels bordering the repair, separately on each side and in each material.
  const samples = new Map()
  const stride = Math.max(3, Math.ceil(Math.max(right - left, bottom - top) / 200))
  for (let y = Math.max(0, top - 24); y < Math.min(f.height, bottom + 24); y += stride) {
    for (let x = Math.max(0, left - 24); x < Math.min(f.width, right + 24); x += stride) {
      if (!clean(f, x, y)) continue
      const near = [
        [-24, 0],
        [24, 0],
        [0, -24],
        [0, 24],
      ].some(([ox, oy]) => {
        const a = x + ox,
          b = y + oy
        return a >= left && a < right && b >= top && b < bottom && f.coverage[b * f.width + a]
      })
      if (!near) continue
      const s = sample(x, y)
      if (!s) continue
      const group = s.material * 2 + Number(x > (left + right) / 2),
        values = samples.get(group) ?? [[], [], []]
      for (let c = 0; c < 3; c++) values[c].push(f.source[(y * f.width + x) * 3 + c] - s.color[c])
      samples.set(group, values)
    }
  }
  const biases = new Map(
    [...samples]
      .filter(([, v]) => v[0].length >= 5)
      .map(([k, v]) => [k, v.map((a) => clamp(median(a), -32, 32))]),
  )
  return {
    left,
    right,
    top,
    bottom,
    lines,
    paint(x, y) {
      const weight = polygonWeight(target, x + 0.5, y + 0.5)
      if (!weight) return null
      const s = sample(x, y)
      if (!s) return null
      const a = biases.get(s.material * 2),
        b = biases.get(s.material * 2 + 1)
      const t = clamp((x - left) / (right - left), 0, 1)
      const color = s.color.map((v, c) =>
        clamp(v + blend(a?.[c] ?? b?.[c] ?? 0, b?.[c] ?? a?.[c] ?? 0, t), 0, 255),
      )
      return { color, weight }
    },
  }
}

export function renderProposal(frame, regions) {
  assert(
    Array.isArray(regions) && regions.length >= 1 && regions.length <= 4,
    'Use one to four repair regions.',
  )
  const layouts = regions.map((r) => buildRegion(frame, r))
  const output = Buffer.from(frame.fill),
    touched = Buffer.alloc(frame.coverage.length)
  for (const layout of layouts) {
    for (let y = layout.top; y < layout.bottom; y++)
      for (let x = layout.left; x < layout.right; x++) {
        const i = y * frame.width + x
        if (!frame.coverage[i] || frame.protect[i] === 255) continue
        const s = layout.paint(x, y)
        if (!s) continue
        assert(!touched[i], 'Repair regions must have disjoint effective coverage.')
        const alpha = s.weight * (frame.coverage[i] / 255) * (1 - frame.protect[i] / 255)
        touched[i] = 1
        for (let c = 0; c < 3; c++)
          output[i * 3 + c] = Math.round(blend(frame.fill[i * 3 + c], s.color[c], alpha))
      }
  }
  assert(
    touched.includes(1),
    'No supported pixels inside the repair. Check target, bands and donor support.',
  )
  return { output, touched, alignedEdges: layouts.map((l) => l.lines) }
}

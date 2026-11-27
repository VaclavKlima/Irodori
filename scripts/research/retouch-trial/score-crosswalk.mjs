// Reuse the pre-trial signed edge profiles and join locations. A missing edge is counted as missing.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { loadFrame, readJson, rgb, saveJson } from './frames.mjs'
import { verifyMarkingReview } from './marking.mjs'

const [spec, session, study, originalMask] = process.argv.slice(2)
const f = await loadFrame(resolve(spec)),
  verdict = await readJson(join(session, 'agent-verdict.json'))
assert(
  f.photo === 'crosswalk' &&
    verdict.revision === f.revision &&
    (await readJson(join(session, 'live-receipt.json'))).status === 'completed',
)
const method = f.marking ? await verifyMarkingReview(f, session, verdict) : undefined
const { edges } = await readJson(study)
const mask = await readFile(originalMask),
  n = f.width,
  scale = n / 1024
assert(f.width === f.height && mask.length === n * n && edges.length === 10)
const index = (x, y) => Math.floor(y * scale) * n + Math.floor(x * scale)
const projected = (e, x) => e.y + e.slope * (x - 20)
const green = (data, x, y) =>
  (data[index(x - 1, y) * 3 + 1] + data[index(x, y) * 3 + 1] + data[index(x + 1, y) * 3 + 1]) / 3
function edge(data, e, x, center, original) {
  let best = null,
    threshold = 12
  for (let d = -8; d <= 8; d += 0.5) {
    const y = center + d
    if (y < 3 || y > 1021) continue
    if (original && [-2, 0, 2].some((k) => mask[index(x, y + k)] || mask[index(x + k, y)])) continue
    const strength = e.sign * (green(data, x, y + 1.25) - green(data, x, y - 1.25))
    if (strength > threshold) {
      best = y
      threshold = strength
    }
  }
  return best
}
const anchors = []
for (const [id, e] of edges.slice(0, -1).entries())
  for (const side of ['left', 'right']) {
    const direction = side === 'left' ? 1 : -1
    const joinX = Array.from({ length: 185 }, (_, i) => (side === 'left' ? 25 + i : 464 - i)).find(
      (x) => mask[index(x, projected(e, x))] > 220,
    )
    assert(joinX !== undefined)
    const observedX = joinX - 7 * direction,
      y = edge(f.source, e, observedX, projected(e, observedX), true)
    assert(y !== null)
    anchors.push({
      id,
      side,
      e,
      x: joinX + 10 * direction,
      expected: (at) => y + e.slope * (at - observedX),
    })
  }
const aggregate = (values) => {
  const detected = values.filter((v) => v !== null)
  return {
    samples: values.length,
    detected: detected.length,
    mean: detected.length ? detected.reduce((s, x) => s + x, 0) / detected.length : null,
  }
}
function measure(data) {
  const displacement = anchors.map((a) => {
    const expected = a.expected(a.x),
      found = edge(data, a.e, a.x, expected, false)
    return found === null ? null : Math.abs(found - expected) * scale
  })
  const widths = []
  for (const side of ['left', 'right']) {
    const seq = anchors.filter((a) => a.side === side)
    for (let i = 0; i < 8; i += 2) {
      const a = seq[i],
        b = seq[i + 1],
        x = side === 'left' ? Math.max(a.x, b.x) : Math.min(a.x, b.x)
      const ya = a.expected(x),
        yb = b.expected(x),
        ra = edge(data, a.e, x, ya, false),
        rb = edge(data, b.e, x, yb, false)
      widths.push({
        side,
        error: ra === null || rb === null ? null : Math.abs(rb - ra - (yb - ya)) * scale,
      })
    }
  }
  return {
    edges: aggregate(displacement),
    leftEdges: aggregate(displacement.filter((_, i) => anchors[i].side === 'left')),
    rightEdges: aggregate(displacement.filter((_, i) => anchors[i].side === 'right')),
    width: aggregate(widths.map((v) => v.error)),
    leftWidth: aggregate(widths.filter((v) => v.side === 'left').map((v) => v.error)),
    displacement,
    widths,
  }
}
const scores = { saved: measure(f.fill) }
assert(
  Math.abs(scores.saved.edges.mean - 1.5706922743055556) < 1e-8,
  'Frozen saved join measurements drifted.',
)
for (const id of verdict.attempts)
  scores[id] = measure(await rgb(join(session, id + '.png')).toBuffer())
if (!method) scores.control = measure(await rgb(join(session, 'control/control.png')).toBuffer())
await saveJson(join(session, 'crosswalk-scores.json'), { revision: f.revision, method, scores })
for (const [name, s] of Object.entries(scores))
  console.log(name, s.edges, s.leftEdges, s.width, s.leftWidth)

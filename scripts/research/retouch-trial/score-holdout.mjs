// Score the public holdout only after its blinded thread has finished. Never send the reference to the model.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { hash, loadFrame, readJson, rgb, saveJson } from './frames.mjs'
import { verifyMarkingReview } from './marking.mjs'

const [spec, session, fixture] = process.argv.slice(2)
const f = await loadFrame(resolve(spec))
const verdict = await readJson(join(session, 'agent-verdict.json'))
assert(
  f.photo === 'bridge' &&
    verdict.revision === f.revision &&
    (await readJson(join(session, 'live-receipt.json'))).status === 'completed',
)
const method = f.marking ? await verifyMarkingReview(f, session, verdict) : undefined
const source = await readJson(join(fixture, 'source.json'))
const original = await readFile(
  new URL(
    '../../../assets/tests/images/raster/wikimedia/sky-selection/originals/Sky_bridge.jpg',
    import.meta.url,
  ),
)
assert.equal(hash(original), 'e85f120ee2d4179dba0301f0668ded1f20d49cc5ebe96997a68da41b2ff3fcf0')
const truth = await rgb(join(fixture, 'clean-reference.png')).toBuffer()
const recreated = await sharp(original)
  .autoOrient()
  .withIccProfile('srgb', { attach: false })
  .extract(source.crop)
  .removeAlpha()
  .raw()
  .toBuffer()
assert(recreated.equals(truth), 'The withheld crop does not match the tracked photograph.')
const marking = await readJson(join(fixture, 'marking.json'))
const luma = (data, i) => 0.2126 * data[3 * i] + 0.7152 * data[3 * i + 1] + 0.0722 * data[3 * i + 2]
function markingScore(data) {
  // A fixed native window and original 99-column probe, independent of the renderer's touched map.
  const columns = Array.from({ length: f.width }, (_, x) => x).filter(
    (x) => f.coverage[marking.row * f.width + x],
  )
  assert.equal(columns.length, 99)
  let sum = 0,
    count = 0
  const thirds = [0, 0, 0]
  for (const [j, x] of columns.entries()) {
    const [above, below] = marking.comparisonRows
    thirds[Math.floor(j / 33)] +=
      (luma(data, marking.row * f.width + x) -
        (luma(data, above * f.width + x) + luma(data, below * f.width + x)) / 2) /
      33
    for (let y = 309; y <= 333; y++) {
      const i = y * f.width + x
      if (!f.coverage[i] || f.protect[i] === 255) continue
      for (let c = 0; c < 3; c++) sum += Math.abs(data[i * 3 + c] - truth[i * 3 + c])
      count++
    }
  }
  return { localMae: sum / (count * 3), localCount: count, contrastByThird: thirds }
}
function score(data) {
  let error = 0,
    edgeError = 0,
    count = 0,
    edgeCount = 0,
    energy = 0,
    textureCount = 0,
    line = 0,
    lineCount = 0
  const w = f.width,
    row = marking.row,
    [above, below] = marking.comparisonRows
  for (let i = 0; i < f.coverage.length; i++) {
    if (!f.coverage[i] || f.protect[i] === 255) continue
    const d =
      Math.abs(truth[3 * i] - data[3 * i]) +
      Math.abs(truth[3 * i + 1] - data[3 * i + 1]) +
      Math.abs(truth[3 * i + 2] - data[3 * i + 2])
    error += d
    count++
    if ([-3, 3, -3 * w, 3 * w].some((offset) => !f.coverage[i + offset])) {
      edgeError += d
      edgeCount++
    } else {
      const high = luma(data, i) - [-1, 1, -w, w].reduce((sum, k) => sum + luma(data, i + k), 0) / 4
      energy += high * high
      textureCount++
    }
  }
  // The original 99-column lane probe includes the entire occlusion between intact stripe ends.
  for (let x = 0; x < w; x++)
    if (f.coverage[row * w + x]) {
      line += luma(data, row * w + x) - (luma(data, above * w + x) + luma(data, below * w + x)) / 2
      lineCount++
    }
  return {
    ...(method ? markingScore(data) : {}),
    covered: count,
    mae: error / (3 * count),
    edgeMae: edgeError / (3 * edgeCount),
    edgeCount,
    textureHighPassRms: Math.sqrt(energy / textureCount),
    textureCount,
    lineContrast: line / lineCount,
    lineCount,
  }
}
const scores = { reference: score(truth), saved: score(f.fill) }
for (const id of verdict.attempts)
  scores[id] = score(await rgb(join(session, id + '.png')).toBuffer())
if (!method) scores.control = score(await rgb(join(session, 'control/control.png')).toBuffer())
await saveJson(join(session, 'holdout-scores.json'), {
  revision: f.revision,
  method,
  originalSha256: hash(original),
  cleanRgbSha256: hash(truth),
  scores,
})
console.log(scores)

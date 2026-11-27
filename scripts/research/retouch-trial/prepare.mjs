// Prepare blind inputs from the four retained SDR checkpoints, without importing a photograph.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { loadFrame, readJson, saveJson, verifyPixels } from './frames.mjs'

const args = process.argv.slice(2)
assert(
  args.length === 5,
  'Use GALLERY_MATRIX STREET_FILL_DIRECTORY CROSSWALK_DIRECTORY BRIDGE_DIRECTORY OUTPUT_PARENT.',
)
const [matrix, street, crosswalk, bridge, parent] = await Promise.all(args.map((p) => realpath(p)))
const run = await mkdtemp(join(parent, 'console-sdr-'))
console.log(run)
const inputs = join(run, 'inputs')
await mkdir(inputs, { mode: 0o700 })
const manifest = await readJson(join(matrix, 'inputs.json'))
const tasks = {
  boat: 'Remove the boat. Judge whether large waves continue naturally through the former hull at the same scale and direction. Inspect water beyond its immediate neighborhood.',
  pedestrian:
    'Remove the plaza pedestrian. Repair only defective pavement, follow its slope and keep the railing. Look for an introduced dark diagonal mark or mismatch in texture.',
  crosswalk:
    'Improve the broken join in the saved street crosswalk, especially on the left. Pair both visible ends of both edges of each supported stripe. Judge stripe width, paint and asphalt independently, and any remaining silhouette.',
  bridge:
    'Judge the removal of the person from this bridge photograph. Reconstruct supported lines and texture through the former subject and inspect for fragments.',
}
async function add(photo, spec) {
  const file = join(inputs, photo + '.json')
  await saveJson(file, { photo, task: tasks[photo], ...spec })
  const f = await loadFrame(file)
  console.log(photo, f.width, f.height, verifyPixels(f, f.fill).zero, f.revision)
}
for (const id of ['boat', 'pedestrian']) {
  const item = manifest.cases.find((c) => c.id === id),
    dir = join(matrix, id),
    c = item.crop
  await add(id, {
    source: join(dir, 'source-native.png'),
    fill: join(dir, 'powerpaint-composite.png'),
    coverage: join(dir, 'coverage.r8'),
    protect: join(dir, 'protected.r8'),
    maskRect: [c.left, c.top, c.width, c.height],
    detail: item.detail.map((v) => Math.round((v * item.source.width) / 1024)),
  })
}
// Recreate the frozen 16-pixel taper of the retained left-join preview from its two original planes.
const n = 2227
const coverage = await readFile(join(street, 'coverage.r8'))
const gate = await sharp(join(street, 'mask-inference.png'))
  .resize(n, n, { kernel: 'nearest' })
  .greyscale()
  .raw()
  .toBuffer()
assert.equal(coverage.length, n * n)
assert.equal(gate.length, n * n)
const distance = Uint8Array.from(coverage, (a) => (a >= 192 ? 0 : 31))
for (let i = 0; i < distance.length; i++) {
  if (i % n) distance[i] = Math.min(distance[i], distance[i - 1] + 1)
  if (i >= n) distance[i] = Math.min(distance[i], distance[i - n] + 1)
}
for (let i = distance.length - 1; i >= 0; i--) {
  if (i % n < n - 1) distance[i] = Math.min(distance[i], distance[i + 1] + 1)
  if (i + n < distance.length) distance[i] = Math.min(distance[i], distance[i + n] + 1)
}
const alpha = Uint8Array.from(coverage, (a, i) => {
  const t = Math.min(1, Math.max(0, (distance[i] - 5) / 11))
  return gate[i] && distance[i] < 16 ? Math.max(a, Math.round(255 * (1 - t * t * (3 - 2 * t)))) : a
})
assert.equal(
  alpha.reduce((count, a) => count + Number(!a), 0),
  3659315,
  'Street coverage differs from the frozen crosswalk checkpoint.',
)
const plane = join(inputs, 'street-coverage.r8')
await writeFile(plane, alpha, { flag: 'wx', mode: 0o600 })
await add('crosswalk', {
  source: join(street, 'source-native.png'),
  fill: join(crosswalk, 'crosswalk-repair.png'),
  coverage: plane,
  detail: [5, 1890, 580, 337],
})
await add('bridge', {
  source: join(bridge, 'context.png'),
  fill: join(bridge, 'sdxl-composite.png'),
  coverage: join(bridge, 'coverage.png'),
  detail: [342, 185, 385, 700],
})

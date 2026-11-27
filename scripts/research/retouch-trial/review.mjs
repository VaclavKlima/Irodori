// Generate a portable local comparison. Only anonymous letters and copies of lossless images enter the viewer.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { hash, loadFrame, readJson, rgb, saveJson, verifyPixels } from './frames.mjs'

const [specification, output] = process.argv.slice(2)
assert(specification && output, 'Use PRIVATE_REVIEW_PLAN NEW_REVIEW_DIRECTORY.')
const plan = await readJson(specification),
  from = dirname(resolve(specification))
const path = (p) => resolve(from, p)
await mkdir(output, { mode: 0o700 })
const reviewId = randomUUID(),
  cases = [],
  key = []
for (const item of plan.cases) {
  const spec = await readJson(path(item.manifest)),
    frame = await loadFrame(path(item.manifest))
  const dir = path(item.session),
    verdict = await readJson(join(dir, 'agent-verdict.json')),
    live = await readJson(join(dir, 'live-receipt.json'))
  assert(
    verdict.revision === frame.revision && live.status === 'completed',
    'Finish the blind agent trial before preparing the key.',
  )
  const judged = verdict.judged === 'saved' ? 'Saved fill' : 'Console ' + verdict.judged
  let entries = [
    {
      name: 'Saved fill',
      file: resolve(dirname(path(item.manifest)), spec.fill),
      expected: frame.hashes.fill,
      decoded: true,
    },
  ]
  for (const id of verdict.attempts) {
    const r = await readJson(join(dir, id + '.json'))
    assert.equal(r.revision, frame.revision)
    entries.push({ name: 'Console ' + id, file: join(dir, id + '.png'), expected: r.pngSha256 })
  }
  if (item.control) {
    const r = await readJson(join(dir, 'control/receipt.json'))
    assert.equal(r.revision, frame.revision)
    entries.push({
      name: 'Hand-guided control',
      file: join(dir, 'control/control.png'),
      expected: r.pngSha256,
    })
  }
  for (const ref of item.references ?? []) entries.push({ ...ref, file: path(ref.file) })
  if (item.pairOnly) entries = entries.filter((e) => e.name === judged || e.name === item.compare)
  for (let i = entries.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[entries[i], entries[j]] = [entries[j], entries[i]]
  }
  const prefix = 'case-' + (cases.length + 1)
  const versions = []
  for (const [i, e] of entries.entries()) {
    const letter = String.fromCharCode(65 + i),
      file = prefix + '-' + letter + '.png'
    const bytes = await readFile(e.file)
    const decoded = await rgb(bytes).toBuffer({ resolveWithObject: true })
    assert.equal(decoded.info.width, frame.width)
    assert.equal(decoded.info.height, frame.height)
    if (e.expected) assert.equal(hash(e.decoded ? decoded.data : bytes), e.expected)
    if (e.name !== 'Clean reference') verifyPixels(frame, decoded.data)
    await copyFile(e.file, join(output, file))
    versions.push({ letter, file })
    key.push({
      photo: frame.photo,
      revision: frame.revision,
      letter,
      name: e.name,
      sha256: hash(bytes),
    })
  }
  const pair = [judged, item.compare].map(
    (name) => key.find((k) => k.photo === frame.photo && k.name === name)?.letter,
  )
  assert(
    pair.every(Boolean) && pair[0] !== pair[1],
    'Both initial comparison versions must exist and differ.',
  )
  if (randomInt(2)) pair.reverse()
  cases.push({
    id: frame.photo,
    title: item.title,
    width: frame.width,
    height: frame.height,
    views: item.views,
    versions,
    pair,
  })
}
const template = await readFile(join(import.meta.dirname, 'review.html'), 'utf8')
const html = template.replace(
  '/* REVIEW_DATA */ null',
  JSON.stringify({ reviewId, cases }).replaceAll('<', '\\u003c'),
)
assert(html !== template)
await writeFile(join(output, 'review.html'), html, { flag: 'wx', mode: 0o600 })
await saveJson(join(output, 'method-key.json'), { reviewId, key })
console.log(join(output, 'review.html'))

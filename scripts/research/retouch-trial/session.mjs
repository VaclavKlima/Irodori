import assert from 'node:assert/strict'
import { appendFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  hash,
  loadFrame,
  maskBounds,
  pixels,
  readJson,
  rect,
  rgb,
  saveJson,
  verifyPixels,
  view,
} from './frames.mjs'
import { renderProposal } from './render.mjs'
import { markingIdentity, renderMarking } from './marking.mjs'
import { names } from './tools.mjs'

const words = (text) => ({ type: 'text', text })
const image = (png) => ({ type: 'image', mimeType: 'image/png', data: png.toString('base64') })
function intersects(mask, width, box) {
  const [x, y, w, h] = box
  for (let row = y; row < y + h; row++) {
    if (mask.subarray(row * width + x, row * width + x + w).some((v) => v > 0)) return true
  }
  return false
}
const observations = (v) =>
  ['seam', 'repeatedTexture', 'brokenLine', 'subjectFragment'].every(
    (k) => typeof v?.[k] === 'string' && v[k].trim().length && v[k].length <= 900,
  )

export async function writeCandidate(frame, regions, directory, name) {
  const { output, touched, ...measurements } = frame.marking
    ? await renderMarking(frame)
    : renderProposal(frame, regions)
  const png = await pixels(output, frame).png().toBuffer()
  const decoded = await rgb(png).toBuffer()
  const exact = verifyPixels(frame, decoded, touched)
  assert(exact.changed > 0, 'This proposal changes no decoded pixel.')
  await writeFile(join(directory, name + '.png'), png, { mode: 0o600, flag: 'wx' })
  return { exact, ...measurements, pngSha256: hash(png), decoded, touched }
}

export async function openSession(manifest, directory) {
  const frame = await loadFrame(manifest)
  const binding = await readJson(join(directory, 'binding.json'))
  assert.equal(binding.revision, frame.revision, 'The frozen source or revision changed.')
  const marking = frame.marking ? await markingIdentity(frame) : undefined
  assert.deepEqual(binding.marking, marking, 'The marking method or guides changed after freezing.')
  const token = hash(binding.session + ' ' + (marking?.recipe ?? frame.revision))
  const bounds = maskBounds(frame),
    versions = new Map([
      ['saved', frame.fill],
      ['source', frame.source],
      ['mask', frame.source],
    ])
  const inspections = new Set(),
    attempts = [],
    changedAreas = new Map()
  let done = false,
    opened = false
  // An exclusive process lease prevents two transports from receiving separate attempt budgets.
  await writeFile(join(directory, 'session.lock'), randomUUID(), { mode: 0o600, flag: 'wx' })
  const record = (event) =>
    appendFile(
      join(directory, 'events.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n',
      { mode: 0o600 },
    )
  const snapshot = async (name, area, scale, explicit = false) => {
    assert(['fit', 'native'].includes(scale), 'Choose fit or native.')
    const data = versions.get(name)
    assert(data, 'Unknown preview for this session.')
    const box = area ?? (scale === 'native' ? frame.detail : [0, 0, frame.width, frame.height])
    const { width, height } = rect(box, frame.width, frame.height)
    if (scale === 'native')
      assert(width <= 900 && height <= 900, 'Native views have a 900 px limit on each dimension.')
    const png = await view(frame, data, box, name === 'mask', scale === 'native' ? null : 768)
    const [dx, dy, dw, dh] = frame.detail
    const includesDetail =
      box[0] <= dx && box[1] <= dy && box[0] + width >= dx + dw && box[1] + height >= dy + dh
    if (
      explicit &&
      scale === 'native' &&
      (!marking || includesDetail) &&
      intersects(changedAreas.get(name) ?? frame.coverage, frame.width, box)
    )
      inspections.add(name)
    await record({ operation: 'inspect', version: name, scale, box, sha256: hash(png) })
    return [words(name + ' ' + scale + ' | native box ' + JSON.stringify(box)), image(png)]
  }
  return async (name, a) => {
    assert(!done, 'This trial is closed.')
    assert(a.requestId === binding.session, 'Wrong frozen request.')
    if (name === names[0]) {
      const content = [
        words(
          JSON.stringify({
            photo: frame.photo,
            frame: token,
            width: frame.width,
            height: frame.height,
            repairBounds: bounds,
            nativeDetail: frame.detail,
            task: frame.task,
            ...(marking
              ? {
                  visibleEnds: frame.marking,
                  nativeReview: 'Include the entire nativeDetail box when inspecting each version.',
                }
              : {}),
            maskLegend: 'red = removal, green = Protect',
          }),
        ),
      ]
      for (const v of ['source', 'mask', 'saved']) content.push(...(await snapshot(v, null, 'fit')))
      opened = true
      return content
    }
    assert(opened && a.frame === token, 'Stale frame or wrong trial. Open context first.')
    if (name === names[1]) return snapshot(a.version, a.box, a.scale, true)
    if (name === names[2]) {
      assert(
        inspections.has('source') && inspections.has('saved'),
        'Inspect the original and saved repair at native size first.',
      )
      assert(
        attempts.length < 2 && a.parent === (attempts.at(-1) ?? 'saved'),
        'Only one revision of the first proposal is available.',
      )
      if (marking)
        assert(
          !attempts.length && a.regions === undefined && a.parent === 'saved',
          'This marking trial allows one fixed render from the saved fill.',
        )
      if (attempts.length)
        assert(
          inspections.has('p1') && observations(a.observations),
          'Inspect p1 at native size and describe its defects before revising.',
        )
      const id = 'p' + (attempts.length + 1)
      const { decoded, touched, ...receipt } = await writeCandidate(frame, a.regions, directory, id)
      await saveJson(join(directory, id + '.json'), {
        revision: frame.revision,
        marking,
        ...a,
        ...receipt,
      })
      attempts.push(id)
      versions.set(id, decoded)
      changedAreas.set(id, touched)
      await record({ operation: 'preview', id, parent: a.parent, exact: receipt.exact })
      return [
        words(id + ' rendered. Inspect the repair and joins before choosing.'),
        ...(await snapshot(id, null, 'fit')),
        ...(await snapshot(id, null, 'native')),
      ]
    }
    assert(name === names[3], 'Unknown trial tool.')
    if (marking)
      assert(
        attempts.length === 1 && inspections.has('p1'),
        'Review the fixed marking candidate at nativeDetail before recording a verdict.',
      )
    assert(
      observations(a.observations) && typeof a.reason === 'string' && a.reason.trim(),
      'Describe all four defects and your decision.',
    )
    assert(
      !attempts.length || inspections.has(attempts.at(-1)),
      'Inspect the latest candidate at native size, inside its changed area.',
    )
    assert(
      inspections.has(a.judged) && (attempts.includes(a.judged) || a.judged === 'saved'),
      'Judge a native-size result you actually inspected.',
    )
    assert(
      a.choice === 'reject' || a.choice === a.judged,
      'The preference and judged version disagree.',
    )
    assert(
      attempts.length > 0 || a.choice === 'reject',
      'Render a proposal before choosing a result.',
    )
    await saveJson(join(directory, 'agent-verdict.json'), {
      revision: frame.revision,
      marking,
      ...a,
      attempts,
    })
    await record({ operation: 'verdict', choice: a.choice, judged: a.judged })
    done = true
    return [words('Your research verdict is recorded.')]
  }
}

// Operator-only. The blinded model's tool server never imports this module or receives these paths.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { loadFrame, readJson, saveJson } from './frames.mjs'
import { writeCandidate } from './session.mjs'

const [spec, session, recipe] = process.argv.slice(2)
assert(spec && session && recipe, 'Use MANIFEST COMPLETED_AGENT_DIRECTORY PRIVATE_CONTROL_RECIPE.')
const frame = await loadFrame(resolve(spec)),
  completed = await readJson(join(session, 'live-receipt.json'))
const verdict = await readJson(join(session, 'agent-verdict.json'))
assert(
  completed.status === 'completed' && verdict.revision === frame.revision,
  'The blinded trial must finish first.',
)
const control = await readJson(recipe)
assert(
  control.revision === frame.revision && control.provenance,
  'Specify revision-bound hand-picked guidance and provenance.',
)
const out = join(session, 'control')
await mkdir(out, { mode: 0o700 })
const candidate = await writeCandidate(frame, control.regions, out, 'control')
await saveJson(join(out, 'receipt.json'), {
  ...control,
  exact: candidate.exact,
  alignedEdges: candidate.alignedEdges,
  pngSha256: candidate.pngSha256,
})
console.log(frame.photo, candidate.exact)

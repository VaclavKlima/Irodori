// Decode the photographer's actual letter choices against the key generated for that review.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { hash, readJson, saveJson } from './frames.mjs'

const [keyPath, input, destination] = process.argv.slice(2)
const key = await readJson(keyPath),
  bytes = await readFile(input)
const local = input.endsWith('.jsonl')
const ballot = local
  ? {
      reviewId: key.reviewId,
      photographerVerdicts: bytes
        .toString('utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    }
  : JSON.parse(bytes)
assert(
  ballot.reviewId === key.reviewId && Array.isArray(ballot.photographerVerdicts),
  'The ballot belongs to a different review.',
)
const verdicts = ballot.photographerVerdicts.map((v) => {
  if (local) assert.equal(v.reviewId, key.reviewId, 'Submission belongs to a different review.')
  const lookup = (letter) => key.key.find((k) => k.photo === v.photo && k.letter === letter)
  const left = lookup(v.left),
    right = lookup(v.right)
  assert(
    left &&
      right &&
      left.letter !== right.letter &&
      ['left', 'right', 'tie', 'unsure', 'reject'].includes(v.choice),
    'Unknown photograph, pair or preference.',
  )
  return {
    ...v,
    revision: left.revision,
    leftMethod: left.name,
    rightMethod: right.name,
    preference: v.choice === 'left' ? left.name : v.choice === 'right' ? right.name : v.choice,
  }
})
await saveJson(destination, {
  reviewId: key.reviewId,
  source: local ? 'viewer submissions' : 'photographer ballot',
  ballotSha256: hash(bytes),
  verdicts,
})
console.log(verdicts.map((v) => [v.photo, v.preference]))

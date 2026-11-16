import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { detailLuminance } from '../src/shared/spatial-detail'
import type { ColorPrimaries } from '../src/shared/color-model'
import { selectPlan, suites } from '../scripts/verification-plan'

interface Vector {
  id: string
  width: number
  height: number
  primaries: ColorPrimaries
  rgba: number[]
  mask: number[]
  passes: number[]
  expected: number[]
  descriptive: {
    exactSourceWordIndices: number[]
    sourcePeriodPixels?: number
    featureRmsGain?: number
    responseSampleIndices?: number[]
  }
}
const root = 'assets/tests/references/masked-clarity/'
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const protocol = JSON.parse(await readFile(`${root}protocol.json`, 'utf8'))
const reference = JSON.parse(await readFile(`${root}reference.json`, 'utf8')) as {
  policy: string
  cases: Vector[]
  tolerance: { absolute: number; relative: number }
}
const words = (values: number[]) => new Uint32Array(Float32Array.from(values).buffer)
const featureGain = (entry: Vector) => {
  const weights = detailLuminance(entry.primaries)
  const rms = (rgba: number[]) => {
    const values: number[] = []
    for (let pixel = 0; pixel < entry.width * entry.height; pixel++) {
      const long =
        entry.width >= entry.height ? pixel % entry.width : Math.floor(pixel / entry.width)
      if (long < 128 || long >= 384) continue
      values.push(
        Math.asinh(weights.reduce((sum, w, c) => sum + w * rgba[4 * pixel + c], 0) / 0.18),
      )
    }
    expect(values.length).toBeGreaterThan(0)
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
  }
  return rms(entry.expected) / rms(entry.rgba)
}

test('Clarity method and independent sources are frozen before candidate execution', async () => {
  expect(hash(await readFile(`${root}protocol.json`))).toBe(
    'f02661bf7f6fac3e9ec14b8d13fec7ce94b2a4c68b81fbd2794ba35d5c359640',
  )
  const lock = JSON.parse(await readFile(`${root}frozen-lock.json`, 'utf8')) as {
    version: number
    policy: string
    files: { path: string; sha256: string }[]
  }
  expect(lock.version).toBe(1)
  expect(lock.policy).toBe(protocol.id)
  for (const path of [
    `${root}protocol.json`,
    protocol.references.generator,
    protocol.references.numeric,
    protocol.references.photographs,
    protocol.sourcePin.notice,
    'package-lock.json',
  ]) {
    const pin = lock.files.find((entry) => entry.path === path)
    expect(pin, `Missing frozen dependency: ${path}`).toBeDefined()
    expect(hash(await readFile(path))).toBe(pin!.sha256)
  }
  expect(protocol.algorithm).toMatchObject({
    pyramidLevels: 6,
    modifiedBands: [3, 4],
    fullNativeSupportBoundPx: 128,
    anchors: { minimum: -6, maximum: 6, step: 0.125, count: 97 },
  })
  expect(reference.policy).toBe(protocol.id)
  expect(reference.tolerance).toMatchObject({
    absolute: protocol.gates.absoluteRgb,
    relative: protocol.gates.relativeRgb,
  })
})

test('bounded references retain signed HDR, both primaries, alpha and exact bypass words', () => {
  expect(new Set(reference.cases.map((entry) => entry.id)).size).toBe(reference.cases.length)
  expect(new Set(reference.cases.map((entry) => entry.primaries))).toEqual(
    new Set(['srgb', 'rec2020']),
  )
  const amounts = new Set<number>()
  let hidden = 0,
    negative = 0,
    aboveWhite = 0,
    changed = 0
  for (const entry of reference.cases) {
    expect(entry.rgba.length).toBe(entry.width * entry.height * 4)
    expect(entry.expected.length).toBe(entry.rgba.length)
    expect(entry.mask.length).toBe(entry.width * entry.height)
    expect(entry.width * entry.height).toBeLessThanOrEqual(513 * 17)
    expect([...entry.rgba, ...entry.expected, ...entry.mask].every(Number.isFinite)).toBe(true)
    expect(
      [...entry.rgba, ...entry.expected, ...entry.mask].every((v) => Math.fround(v) === v),
    ).toBe(true)
    const source = words(entry.rgba),
      expected = words(entry.expected)
    for (const amount of entry.passes) amounts.add(amount)
    const mismatches = entry.descriptive.exactSourceWordIndices.filter(
      (index) => expected[index] !== source[index],
    )
    expect(mismatches, entry.id).toEqual([])
    let alphaChanged = 0,
      bypassChanged = 0
    for (let pixel = 0; pixel < entry.mask.length; pixel++) {
      const offset = 4 * pixel,
        alpha = entry.rgba[offset + 3]
      alphaChanged += Number(expected[offset + 3] !== source[offset + 3])
      if (alpha === 0) hidden++
      else {
        negative += Number(entry.rgba[offset] < 0)
        aboveWhite += Number(entry.rgba[offset] > 1)
      }
      if (entry.mask[pixel] === 0 || alpha === 0 || entry.passes.every((amount) => amount === 0))
        for (let channel = 0; channel < 4; channel++)
          bypassChanged += Number(expected[offset + channel] !== source[offset + channel])
      changed += Number(expected[offset] !== source[offset])
    }
    expect({ alphaChanged, bypassChanged }, entry.id).toEqual({ alphaChanged: 0, bypassChanged: 0 })
  }
  expect([...amounts].sort((a, b) => a - b)).toEqual([-100, -25, 0, 25, 100])
  for (const count of [hidden, negative, aboveWhite, changed]) expect(count).toBeGreaterThan(0)
})

test('independent medium-scale response satisfies the prospectively fixed Clarity gates', () => {
  const gates = protocol.gates.procedural
  const cases = reference.cases.filter(
    (entry) => entry.descriptive.sourcePeriodPixels !== undefined,
  )
  expect(new Set(cases.map((entry) => entry.descriptive.sourcePeriodPixels))).toEqual(
    new Set([2, 4, 8, 16, 32]),
  )
  const failed: { id: string; gain: number; required: string }[] = []
  for (const entry of cases) {
    const period = entry.descriptive.sourcePeriodPixels!,
      gain = featureGain(entry),
      amount = entry.passes[0]
    expect([25, -25]).toContain(amount)
    expect(entry.descriptive.responseSampleIndices).toEqual(
      Array.from({ length: 256 }, (_, i) => i + 128),
    )
    if (period === 16 || period === 32) {
      if (amount > 0 && gain < gates.period16And32Positive25MinFeatureRmsGain)
        failed.push({
          id: entry.id,
          gain,
          required: `>= ${gates.period16And32Positive25MinFeatureRmsGain}`,
        })
      else if (amount < 0 && gain > gates.period16And32Negative25MaxFeatureRmsGain)
        failed.push({
          id: entry.id,
          gain,
          required: `<= ${gates.period16And32Negative25MaxFeatureRmsGain}`,
        })
    } else {
      expect(gain, entry.id).toBeGreaterThanOrEqual(gates.period2And4And8FeatureRmsGainRange[0])
      expect(gain, entry.id).toBeLessThanOrEqual(gates.period2And4And8FeatureRmsGainRange[1])
    }
  }
  const noise = reference.cases.filter((entry) => entry.id.startsWith('flat-noise-'))
  expect(noise).toHaveLength(2)
  for (const entry of noise)
    expect(featureGain(entry)).toBeLessThanOrEqual(gates.flatNoisePositive25MaxFeatureRmsGain)
  expect(failed, 'The fixed method must pass before GPU/photo execution or enablement').toEqual([])
})

test('study targets stay explicit and do not join routine fast selections', () => {
  const matches = suites.filter((suite) => suite.target === 'masked-clarity-prototype')
  expect(matches).toHaveLength(1)
  expect(matches[0]).toMatchObject({ group: 'node', scopes: [], explicitOnly: true })
  expect(
    selectPlan(['--target', 'masked-clarity-prototype']).groups.flatMap((group) => group.files),
  ).toContain(matches[0].file)
  expect(selectPlan(['--fast']).groups.flatMap((group) => group.files)).not.toContain(
    matches[0].file,
  )
})

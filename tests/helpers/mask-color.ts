import { readFileSync } from 'node:fs'
import reference from '../../assets/tests/references/mask-color/reference.json' with { type: 'json' }
import intensity from '../fixtures/color-intensity-reference.json' with { type: 'json' }
import { neutralMaskEdge, neutralMaskLight, type ResolvedMask } from '../../src/shared/masks'
import type { ColorMixerSettings } from '../../src/shared/color-mixer'
import type { ColorGradingSettings } from '../../src/shared/color-grading'

/** All fractional reference coverage is exactly one half at this canonical point. */
export const maskColorReferencePoint = [0.75, 0.5] as const
export function maskColorReferenceMasks(caseId: string): ResolvedMask[] {
  const entry = reference.cases.find((item) => item.id === caseId)
  if (!entry) throw new Error(`Unknown mask-color reference case: ${caseId}`)
  return entry.masks.map((item, index) => ({
    id: `00000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`,
    name: caseId,
    head: null,
    enabled: item.enabled,
    inverted: item.coverage === 1,
    edge: { ...neutralMaskEdge },
    light: { ...item.light },
    color: { ...item.color },
    strokes:
      item.coverage === 0.5
        ? [{ mode: 'add', radius: 0.5, feather: 1, points: [{ x: 0.5, y: 0.5 }] }]
        : [],
  }))
}

/** Reuse the independent creative-color oracle, not the production CPU operators. */
export function maskColorCases(primaries: 'srgb' | 'rec2020') {
  const creative = JSON.parse(
    readFileSync(
      new URL('../../assets/tests/references/creative-color-v2/reference.json', import.meta.url),
      'utf8',
    ),
  ) as {
    configurations: {
      mixer: ColorMixerSettings
      grading: ColorGradingSettings
      intensity: { saturation: number; vibrance: number }
    }[]
    gpuVectors: { primaries: string; input: number[]; output: number[]; configuration: number }[]
  }
  const cases = reference.cases.map(({ id }) => ({
    id,
    masks: maskColorReferenceMasks(id),
    vectors: reference.vectors.filter((v) => v.case === id && v.primaries === primaries),
  }))
  for (const vibrance of [-100, 100]) {
    const id = `vibrance-${vibrance}`
    const [mask] = maskColorReferenceMasks('neutral')
    mask.color.vibrance = vibrance
    const vectors = intensity.vectors
      .filter((v) => v.primaries === primaries && v.saturation === 0 && v.vibrance === vibrance)
      .map(({ input, output }) => ({ case: id, primaries, white: 1, input, output }))
    if (vectors.length !== 66) throw new Error('Incomplete Vibrance reference.')
    cases.push({ id, masks: [mask], vectors })
  }
  for (const [index, config] of creative.configurations.entries()) {
    const vectors = creative.gpuVectors.filter(
      (v) => v.primaries === primaries && v.configuration === index,
    )
    if (vectors.length !== 126) throw new Error('Incomplete creative-color reference.')
    const color = {
      temperature: 0,
      tint: 0,
      ...config.intensity,
      colorMixer: config.mixer,
      colorGrading: config.grading,
    }
    for (const half of index === 9 ? [false, true] : [false]) {
      const id = `creative-${index}${half ? '-half' : ''}`
      const [mask] = maskColorReferenceMasks(half ? 'one-half-blend' : 'neutral')
      // Exercise signed white normalization and a single fractional blend of the entire result.
      const white = half && primaries === 'srgb' ? 2 : 1
      cases.push({
        id,
        masks: [{ ...mask, light: { ...neutralMaskLight }, color }],
        vectors: vectors.map(({ input, output }) => ({
          case: id,
          primaries,
          white,
          input: input.map((v) => v * white),
          output: output.map((v, i) => white * (half ? (v + input[i]) / 2 : v)),
        })),
      })
    }
  }
  return cases
}

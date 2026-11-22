import { observeResourceHardware } from '../../../src/main/resource-settings.ts'
import {
  DEFAULT_RESOURCE_SETTINGS,
  resolveResourcePolicy,
} from '../../../src/shared/resource-policy.ts'

export async function runNumeric({ createGpu, reference, signal, results }) {
  const hardware = await observeResourceHardware()
  const admission = {
    policy: resolveResourcePolicy(
      DEFAULT_RESOURCE_SETTINGS,
      { ram: hardware.ram, gpu: { status: 'unknown', reason: 'adapter-unverified' } },
      0,
    ),
    reservation: { ramBytes: 0, vramBytes: 0 },
  }
  const gpu = await createGpu()
  const tolerance = reference.tolerance
  try {
    for (const entry of reference.cases) {
      signal.throwIfAborted()
      const data = Float32Array.from(entry.input)
      const sourceWords = new Uint32Array(data.buffer)
      const coverage = Float32Array.from(entry.coverage)
      const prepared = await gpu.prepare(
        { data, width: entry.width, height: entry.height, primaries: entry.primaries, admission },
        signal,
      )
      try {
        if (
          prepared.airlight.length !== 3 ||
          prepared.airlight.some(
            (value, index) =>
              !Number.isFinite(value) ||
              Math.abs(value - entry.airlight[index]) > tolerance.airlightAbsolute,
          )
        )
          throw new Error(
            `${entry.id}: airlight ${prepared.airlight} differs from ${entry.airlight}`,
          )

        for (const { amount, expected } of entry.probes) {
          const actual = await prepared.apply({ amount, coverage }, signal)
          const actualWords = new Uint32Array(actual.buffer, actual.byteOffset, actual.length)
          if (data.length !== actual.length || data.length !== expected.length)
            throw new Error(`${entry.id} ${amount}: wrong native output size`)

          let maxAbsoluteError = 0
          let exactWords = 0
          let changedWords = 0
          for (let index = 0; index < actual.length; index++) {
            const pixel = Math.floor(index / 4)
            const bypass = amount === 0 || coverage[pixel] === 0 || data[pixel * 4 + 3] === 0
            const error = Math.abs(actual[index] - expected[index])
            if (
              !Number.isFinite(error) ||
              error > tolerance.absolute + tolerance.relative * Math.abs(expected[index])
            )
              throw new Error(
                `${entry.id} ${amount}: word ${index} is ${actual[index]}, expected ${expected[index]}`,
              )
            if (bypass || index % 4 === 3) {
              if (actualWords[index] !== sourceWords[index])
                throw new Error(`${entry.id} ${amount}: exact source word ${index} changed`)
              exactWords++
            }
            changedWords += Number(actualWords[index] !== sourceWords[index])
            maxAbsoluteError = Math.max(maxAbsoluteError, error)
          }
          if (amount !== 0 && changedWords === 0)
            throw new Error(`${entry.id} ${amount}: a nonzero reference probe made no change`)
          results.push({ id: entry.id, amount, exactWords, changedWords, maxAbsoluteError })
        }
      } finally {
        await prepared.close()
      }
    }
    return { adapter: gpu.adapter, hardware, admission }
  } finally {
    await gpu.close()
  }
}

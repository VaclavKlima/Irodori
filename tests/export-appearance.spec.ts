import { expect, test } from '@playwright/test'
import { halfFloat } from '../src/main/export/codec'
import { compareHdrAppearance, requireComparableFidelity } from './export-appearance.helpers'

function frame(width: number, height: number, r: number, g = r, b = r) {
  const data = new Uint16Array(width * height * 4)
  const rgba = [halfFloat(r), halfFloat(g), halfFloat(b), 0x3c00]
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return data
}

test('appearance uses absolute PQ, Rec.2020 hue and visible pixels, not row padding', () => {
  const black = frame(1, 1, 0)
  const white = compareHdrAppearance(frame(1, 1, 1), black, 1, 1, 1)
  // ST 2084 at 203 cd/m² is 0.58069. A neutral change has only an intensity component.
  expect(white.mean).toBeCloseTo(720 * 0.58069, 2)
  expect(white.meanAbsLuminanceNits).toBeCloseTo(203, 8)
  // Independent colour-science RGB_to_ICtCp PQ example, in absolute cd/m².
  const color = frame(1, 1, 0.45620519 / 203, 0.03081071 / 203, 0.04091952 / 203)
  expect(compareHdrAppearance(color, black, 1, 1, 1).mean).toBeCloseTo(
    720 * Math.hypot(0.07351364, 0.00475253 / 2, 0.09351596),
    1,
  )
  const padded = frame(2, 2, 0)
  padded[4] = padded[12] = 0x7e00
  expect(compareHdrAppearance(padded, frame(1, 2, 0), 1, 2, 2, 1)).toMatchObject({
    pixels: 2,
    changed: 0,
    mean: 0,
    p99: 0,
    aboveOne: 0,
  })
  expect(() => compareHdrAppearance(padded, black, 2, 2, 2)).toThrow('geometry')
  for (const word of [0x7e00, 0x7c00, 0xbc00]) {
    const invalid = Uint16Array.from([word, 0, 0, 0x3c00])
    expect(() => compareHdrAppearance(invalid, invalid, 1, 1, 1)).toThrow('finite, nonnegative')
  }
  expect(() => compareHdrAppearance(new Uint16Array(4), black, 1, 1, 1)).toThrow('opaque')
})

test('different rounding patterns can pass but collecting the same errors into a colored patch fails', () => {
  const width = 64,
    target = frame(width, width, 0.18)
  const sparse = target.slice(),
    shifted = target.slice(),
    patch = target.slice()
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      sparse[4 * (8 * y * width + 8 * x)] = halfFloat(0.25)
      shifted[4 * (8 * y * width + 8 * x + 1)] = halfFloat(0.25)
      patch[4 * (y * width + x)] = halfFloat(0.25)
    }
  const loss = (pixels: Uint16Array) => compareHdrAppearance(pixels, target, width, width, width)
  expect(sparse[0]).not.toBe(shifted[0])
  expect(() => requireComparableFidelity(loss(shifted), loss(sparse))).not.toThrow()
  expect(() => requireComparableFidelity(loss(patch), loss(sparse))).toThrow('8×8 color bias')
  const speck = target.slice()
  speck[0] = halfFloat(1)
  expect(() => requireComparableFidelity(loss(speck), loss(target))).toThrow('worst pixel')
})

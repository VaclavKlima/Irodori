import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { halfFloat, loadUltraHdr } from '../src/main/export/codec'
import { encodeExportHdr, selectedExportEncoder } from '../src/main/export/encoder'
import { validatePrimary } from '../src/main/export/jpeg'
import { fromHalf, readGainJpeg } from './export-reference'

// Two dark strips force unequal/extreme RGB gains next to a gently colored sky.
// Odd dimensions exercise JPEG padding and both diffusion directions at row edges.
const width = 289,
  height = 65
const blackStart = 64,
  blackEnd = 128
async function gradient(blackStripe = false) {
  const hdr = new Uint16Array(width * height * 4),
    primary = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (blackStripe && x >= blackStart && x < blackEnd) {
        hdr[4 * i + 3] = 0x3c00
        continue
      }
      const t = (x - 32 + 0.25 * y) / (width - 32 + height / 4),
        value = 1.5 + 0.45 * t,
        rgb =
          x < 16
            ? [0.54, 0, 0.065]
            : x < 32
              ? [0, 0.2, 2.4]
              : [value * (0.992 + 0.012 * t), value, value * (1.008 - 0.016 * t)]
      primary.fill(x < 32 ? 24 : 194, 3 * i, 3 * i + 3)
      hdr.set([...rgb.map(halfFloat), 0x3c00], 4 * i)
    }
  }
  const sdr = await sharp(primary, { raw: { width, height, channels: 3 } })
    .withIccProfile('srgb')
    .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
    .toBuffer()
  return { hdr, sdr }
}

// Compare 16×16 tile means to the known, uncompressed HDR target. This measures
// broad bands rather than penalizing intentional single-pixel rounding noise.
function skyErrors(actual: Uint16Array, stride: number, target: Uint16Array) {
  let worstBias = 0,
    worstStep = 0
  const above: number[][] = []
  for (let y = 0; y + 16 <= height; y += 16) {
    let left: number[] | undefined
    for (let x = 48, column = 0; x + 16 <= width; x += 16, column++) {
      const error = [0, 0, 0]
      for (let j = y; j < y + 16; j++)
        for (let i = x; i < x + 16; i++)
          for (let c = 0; c < 3; c++)
            error[c] +=
              (fromHalf(actual[4 * (j * stride + i) + c]) -
                fromHalf(target[4 * (j * width + i) + c])) /
              256
      for (let c = 0; c < 3; c++) {
        worstBias = Math.max(worstBias, Math.abs(error[c]))
        for (const neighbor of [left, above[column]])
          if (neighbor) worstStep = Math.max(worstStep, Math.abs(error[c] - neighbor[c]))
      }
      left = above[column] = error
    }
  }
  return { worstBias, worstStep }
}

// Secondary JPEGs from the pre-change pinned native and WASM encoders. Keep the
// supplied primary fixed across qualities to isolate gain-map coding.
const legacyGains = {
  99: '17ae191fcfc4a185a9e751e1a1940a1609dd298c4de47e2798ed558779cf1aa7',
  90: '9783e03a23fef40e4d7d9b99152d2c5ad671ee0705f87d0a7e8eb1b7bd65185b',
  80: '014fdc8913bb11acb5cdc601d05a5f113faae0d5cbeaf9fde5a3b7853bb3dd84',
} as const

for (const backend of new Set([selectedExportEncoder(), 'wasm'] as const))
  test(`${backend}: only Q100 smooths the gradient and preserves independent RGB gains`, async () => {
    const { hdr, sdr } = await gradient(),
      decoder = await loadUltraHdr()
    for (const quality of [99, 100, 90, 80] as const) {
      const directory = test.info().outputPath(String(quality))
      await mkdir(directory, { recursive: true })
      const { output } = await encodeExportHdr(
        hdr,
        width,
        height,
        sdr,
        quality,
        4,
        directory,
        backend,
      )
      validatePrimary(output, sdr)
      const { metadata, gain, tables } = readGainJpeg(output)
      expect(await sharp(gain).metadata()).toMatchObject({ width, height, channels: 3 })
      expect(metadata).toMatchObject({ baseHeadroom: 0, alternateHeadroom: 2, useBase: false })
      if (quality !== 100) {
        expect(createHash('sha256').update(gain).digest('hex')).toBe(legacyGains[quality])
        continue
      }
      expect(metadata.sdrOffset).toEqual([1 / 64, 1 / 64, 1 / 64])
      expect(metadata.hdrOffset).toEqual(metadata.sdrOffset)
      expect(new Set(metadata.min).size).toBe(1)
      expect(new Set(metadata.max).size).toBe(1)
      // Quality-first uses unit steps in both DCT tables, not compact's coarser luma table.
      expect(tables.quantization).toEqual(
        [0, 1].map((id) => Buffer.concat([Buffer.from([id]), Buffer.alloc(64, 1)])),
      )
      // This chart uses only a subset of the symbols in the 416-byte standard Huffman tables.
      expect(tables.huffman.map((table) => table[0])).toEqual([0, 0x10, 1, 0x11])
      expect(tables.huffman.reduce((bytes, table) => bytes + table.length, 0)).toBeLessThan(416)
      const decoded = decoder.inspect(output, 4)
      expect(decoded.gamut).toBe(2)
      const { worstBias, worstStep } = skyErrors(decoded.pixels!, decoded.stride!, hdr)
      expect(worstBias).toBeLessThan(0.02)
      expect(worstStep).toBeLessThan(0.015)
    }
  })

test('Q100 keeps unity gain neutral and the neighboring color gradient smooth', async () => {
  const { hdr, sdr } = await gradient(true)
  const codec = await loadUltraHdr()
  for (const backend of new Set([selectedExportEncoder(), 'wasm'] as const)) {
    const directory = test.info().outputPath(backend)
    await mkdir(directory)
    const { output } = await encodeExportHdr(hdr, width, height, sdr, 100, 4, directory, backend)
    validatePrimary(output, sdr)
    const { metadata, gain } = readGainJpeg(output)
    const unityCode = Math.round((-255 * metadata.min[0]) / (metadata.max[0] - metadata.min[0]))
    expect(metadata.gamma).toEqual([1, 1, 1])
    const decoded = await sharp(gain, { ignoreIcc: true }).removeAlpha().raw().toBuffer()
    // Both edges are on 8×8 JPEG block boundaries. Inside the stripe the
    // supplied SDR and HDR are both black, so the common log gain is zero.
    const neutralRow = Buffer.alloc(3 * (blackEnd - blackStart), unityCode)
    const outside = createHash('sha256')
    for (let y = 0; y < height; y++) {
      const row = decoded.subarray(3 * y * width, 3 * (y + 1) * width)
      expect(
        row.subarray(3 * blackStart, 3 * blackEnd).equals(neutralRow),
        `${backend} row ${y}`,
      ).toBe(true)
      outside.update(row.subarray(0, 3 * blackStart)).update(row.subarray(3 * blackEnd))
    }
    // This historical fingerprint is the WASM encoder's own v2 baseline. It
    // is not a native color reference. Check both encoders against the chart.
    const outsideSha256 = outside.digest('hex')
    if (backend === 'wasm')
      expect(outsideSha256).toBe('368c2440f34126d905e5ceba9dc2be4f51402d6a421cd97e6aed98212d1729ef')
    const { pixels, stride } = codec.inspect(output, 4)
    const { worstBias, worstStep } = skyErrors(pixels!, stride!, hdr)
    expect(worstBias).toBeLessThan(0.02)
    expect(worstStep).toBeLessThan(0.015)
    await test.info().attach(`${backend}-neutral-and-gradient`, {
      contentType: 'application/json',
      body: JSON.stringify({ unityCode, outsideSha256, worstBias, worstStep }),
    })
  }
})

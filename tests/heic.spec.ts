import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, truncate, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { ExportProcess } from '../src/main/export/process'
import { halfFloat } from '../src/main/export/codec'
import { PreviewProcess } from '../src/main/preview-process'
import { encodeHeic, openHeic, verifyHeicCodec } from '../src/main/processing/heic-codec'
import { HEIC_RENDER_VERSION, photoExtensions } from '../src/main/processing/formats'
import { defaultExportOptions } from '../src/shared/export'
import { HDR_HEIC_SOURCE_VERSION } from '../src/shared/hdr'
import { to2020 } from './export-reference'
import { cropAdmission } from './crop-frame.helpers'
import { registeredFixtureSource } from './folder-storage.helpers'
import { commit, scan, setup } from './library.helpers'

const chart = resolve('assets/tests/images/raster/heic/primary-p3.heic')
const iso = resolve('assets/tests/images/raster/heic/iso-p3.heic')
const apple = resolve('assets/tests/images/raster/heic/apple.heic')
const worker = resolve('out/main/preview-worker.js')
const dimensions = { width: 896, height: 2688 }

test('a missing or modified system adapter cannot fall back to a bundled codec', async () => {
  const directory = test.info().outputPath('missing-heic')
  await mkdir(directory)
  await expect(verifyHeicCodec(directory)).rejects.toThrow('missing or invalid')
  await copyFile('out/main/heic/SHA256SUMS', join(directory, 'SHA256SUMS'))
  await writeFile(join(directory, 'irodori-heic'), 'not the system adapter')
  await expect(verifyHeicCodec(directory)).rejects.toThrow('checksum')
})

test('ISO and Apple gain maps reconstruct authored HDR independently of the SDR primary', async () => {
  const t = await setup(new PreviewProcess(worker))
  const { service } = t
  service.cropAdmission = async () => cropAdmission()
  service.fullPreviews.installCropAdmission(service.cropAdmission)
  try {
    const broken = join(t.root, 'unknown-version.heic')
    const bytes = await readFile(iso)
    const tmap = bytes.indexOf('idat') + 4
    expect(tmap).toBeGreaterThan(3)
    bytes[tmap] = 2
    await writeFile(broken, bytes)
    const session = await scan(service, [iso, apple, broken])
    await commit(service, session)
    expect(service.review(session)).toMatchObject({ imported: 3, errors: 0 })
    for (const photo of service.list().photos) {
      const state = await service.getEdits(photo.id)
      if (photo.filename === 'unknown-version.heic') {
        expect(state).toMatchObject({
          hdrEligible: false,
          heic: {
            gainMap: { state: 'sdr-only', reason: expect.stringContaining('displaying SDR') },
          },
        })
        continue
      }
      const legacy = photo.filename === 'apple.heic'
      const encoding = legacy ? 'apple-heic' : 'iso-21496-1-heic'
      expect(state).toMatchObject({
        hdrEligible: true,
        settings: { processing: 'hdr-v1' },
        heic: { gainMap: { state: 'supported', encoding, headroom: 4 } },
      })
      const frame = await service.fullPreviews.requestHdr(photo.id, randomUUID())
      expect(frame?.linear.hdr.source).toMatchObject({
        version: HDR_HEIC_SOURCE_VERSION,
        display: { encoding, headroom: 4, referenceWhiteNits: 203 },
      })
      const lease = service.fullPreviews.acquire(new URL(frame!.linear.url))!
      try {
        const pixels = await readFile(lease.path)
        for (let c = 0; c < 3; c++) {
          expect(pixels.readFloatLE(16 * 48 + c * 4)).toBeCloseTo(legacy ? 1 : 0.25, 2)
          expect(pixels.readFloatLE(16 * 144 + c * 4)).toBeCloseTo(4, 2)
        }
      } finally {
        lease.release()
      }
      expect(await service.fullPreviews.requestHdr(photo.id, randomUUID(), false, 'sdr')).toBeNull()
      const primary = await service.fullPreviews.requestEditing(photo.id, randomUUID())
      const sdr = service.fullPreviews.acquire(new URL(primary.url))!
      try {
        const pixels = await readFile(sdr.path)
        expect(pixels[4 * 48]).toBe(legacy ? 255 : 137)
        expect(pixels[4 * 144]).toBe(255)
        expect(primary.linear?.hdr).toBeUndefined()
      } finally {
        sdr.release()
        await service.fullPreviews.release()
      }
    }
  } finally {
    await t.close()
  }
})

test('HEIC Auto batch exports frozen edits, keeps collisions safe and reopens both renditions', async () => {
  const t = await setup(
    new PreviewProcess(worker),
    undefined,
    new ExportProcess(resolve('out/main/export-worker.js'), worker),
  )
  const { service } = t
  service.cropAdmission = async () => cropAdmission()
  service.fullPreviews.installCropAdmission(service.cropAdmission)
  try {
    const folder = join(t.root, 'batch')
    await mkdir(folder)
    await copyFile(iso, join(folder, 'Glow.heic'))
    await sharp({ create: { width: 73, height: 57, channels: 3, background: '#459ab0' } })
      .withExif({ IFD0: { Artist: 'Artist', Make: 'Maker', ImageDescription: 'private' } })
      .png()
      .toFile(join(folder, 'Plain.png'))
    await service.openPaths([folder])
    const photos = service.list().photos
    const glow = photos.find((photo) => photo.filename === 'Glow.heic')!
    await service.updateEdits(glow.id, { exposureEv: -1 }, 0)
    const preparation = await service.prepareExport(photos.map((p) => p.id))
    expect(preparation).toMatchObject({ hdr: 1, sdr: 1 })
    const grant = await service.exports.store.authorize(folder)
    const request = {
      preparationId: preparation.id,
      destinationId: grant.id,
      action: 'custom' as const,
    }
    const options = { ...defaultExportOptions, format: 'heic' as const, quality: 95 }
    await expect(
      service.startExport({ ...request, options: { ...options, output: 'hdr' } }),
    ).rejects.toThrow('not support HDR HEIC')
    const task = await service.startExport({ ...request, options })
    await expect
      .poll(() => service.listTasks().find((entry) => entry.id === task)?.finishedAt, {
        timeout: 30000,
      })
      .toBeTruthy()
    const results = service.exports.results(task).results
    for (const file of results) expect(file, file.message).toMatchObject({ status: 'exported' })
    expect((await service.getExportPreferences()).lastCustom?.format).toBe('heic')
    const events = service.listTasks().find((entry) => entry.id === task)
      ?.exportWorkerProgress?.events
    expect(events?.filter((event) => event.phase === 'heic-encoded')).toHaveLength(2)
    expect(await readFile(join(folder, 'Glow.heic'))).toEqual(await readFile(iso))
    const output = join(folder, 'Glow (2).heic')
    const decoded = await openHeic(await readFile(output), true)
    expect(decoded.heic.gainMap?.state).toBe('supported')
    expect((await decoded.primary()).data[4 * 144]).toBeLessThan(200)
    expect((await decoded.hdr()).readFloatLE(16 * 144)).toBeCloseTo(2, 1)
    const plain = join(folder, 'Plain.heic')
    expect(await sharp(plain).metadata()).toMatchObject({
      format: 'heif',
      compression: 'hevc',
      width: 73,
      height: 57,
    })
    const data = await readFile(plain)
    expect(data.includes('Artist')).toBe(true)
    expect(data.includes('Maker')).toBe(true)
    expect(data.includes('private')).toBe(false)
    expect((await openHeic(data, true)).heic.gainMap).toBeUndefined()
    await service.openPaths([output])
    const reimport = service.list().photos.find((p) => p.filename === 'Glow (2).heic')!
    expect((await service.getEdits(reimport.id)).settings.processing).toBe('hdr-v1')
  } finally {
    await t.close()
  }
})

test('full-color HEIC gains preserve independent channels across an odd-sized tile grid', async () => {
  const width = 1201,
    height = 802,
    count = width * height
  const rgb = Buffer.alloc(count * 3, 188)
  const half = new Uint16Array(count * 4)
  const expected = to2020([2, 0.25, 1])
  const pixel = [...expected, 1].map(halfFloat)
  for (let i = 0; i < count; i++) half.set(pixel, 4 * i)
  const bytes = await encodeHeic(rgb, width, height, 100, undefined, half, 2)
  const decoded = await openHeic(bytes, true)
  expect(decoded.heic).toMatchObject({ width, height, gainMap: { encoding: 'iso-21496-1-heic' } })
  const hdr = await decoded.hdr()
  for (const x of [32, 512, width - 1])
    for (let c = 0; c < 3; c++) expect(hdr.readFloatLE(x * 16 + c * 4)).toBeCloseTo(expected[c], 1)
})

function patches(data: Buffer) {
  // Sample the middle of each solid patch, away from chroma subsampling boundaries.
  return [1, 3].flatMap((quarter) => {
    const offset = (data.length * quarter) / 4
    return [...data.subarray(offset, offset + 3)]
  })
}

function expectColors(actual: number[], expected = [0, 142, 205, 216, 81, 0]) {
  expect(actual).toHaveLength(expected.length)
  for (const [i, value] of actual.entries())
    expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(3)
}

async function jpeg(path: string, width: number, height: number) {
  const image = sharp(path)
  expect(await image.metadata()).toMatchObject({ format: 'jpeg', width, height })
  return patches(await image.raw().toBuffer())
}

test('review and copy import use the rotated HEIC primary and isolate malformed files', async () => {
  expect(photoExtensions).toEqual(expect.arrayContaining(['heic', 'heif']))
  const processor = new PreviewProcess(worker)
  const t = await setup(processor)
  try {
    const source = join(t.root, 'Input')
    await mkdir(source)
    const valid = join(source, 'Portrait.HEIC')
    await copyFile(chart, valid)
    await writeFile(join(source, 'truncated.heic'), (await readFile(chart)).subarray(0, 120))
    await writeFile(
      join(source, 'not-hevc.heif'),
      await sharp({
        create: { width: 16, height: 16, channels: 3, background: 'blue' },
      })
        .avif()
        .toBuffer(),
    )
    const signal = new AbortController().signal
    expect(await processor.thumbnail(valid, t.root, signal)).toEqual({
      state: 'ready',
      source: 'image',
      heic: { ...dimensions, bitDepth: 8 },
    })
    expectColors(await jpeg(join(t.root, 'thumb.jpg'), 160, 480))
    const session = await scan(t.service, [source])
    expect(t.service.review(session)).toMatchObject({ selected: 3 })
    await commit(t.service, session)
    const review = t.service.review(session)
    expect(review).toMatchObject({ imported: 1, errors: 2 })
    for (const item of review.candidates.filter((item) => item.status === 'error'))
      expect(item.message).toContain('HEIC')
    const [photo] = t.service.list().photos
    expect(photo).toMatchObject({
      ...dimensions,
      filename: 'Portrait.HEIC',
      format: 'HEIC',
      previewSource: 'image',
    })
    expectColors(await jpeg(t.service.imagePath(photo.previewUrl)!, 853, 2560))
    expectColors(await jpeg(t.service.imagePath(photo.thumbnailUrl)!, 160, 480))
    const copy = registeredFixtureSource(t.service.root, photo.id)
    expect(copy).not.toBe(valid)
    expect(await readFile(copy)).toEqual(await readFile(chart))
    expect(await processor.inspect(copy, signal)).toMatchObject({
      heic: { ...dimensions, bitDepth: 8 },
      hdrEligible: false,
    })
    const tooLarge = join(t.root, 'oversize.heic')
    await writeFile(tooLarge, '')
    await truncate(tooLarge, 128 * 1024 ** 2 + 1)
    await expect(processor.thumbnail(tooLarge, t.root, signal)).rejects.toThrow('128 MiB')
  } finally {
    await t.close()
  }
})

test('open in place, edit the native HEIF primary and export the same SDR pixels from the original', async () => {
  const folder = test.info().outputPath('Photos')
  const path = join(folder, 'Chart.HeIf')
  await mkdir(folder)
  await copyFile(chart, path)
  const t = await setup(new PreviewProcess(worker))
  const library = t.service
  library.cropAdmission = async () => cropAdmission()
  library.fullPreviews.installCropAdmission(library.cropAdmission)
  let edited: number[]
  try {
    await library.openPaths([folder])
    const [photo] = library.list().photos
    expect(registeredFixtureSource(library.root, photo.id)).toBe(path)
    expect(await library.getEdits(photo.id)).toMatchObject({
      heic: { ...dimensions, bitDepth: 8 },
      hdrEligible: false,
      settings: { processing: 'display-referred-v1' },
    })
    const preview = async () => {
      const token = randomUUID()
      const frame = await library.fullPreviews.requestEditing(photo.id, token)
      const lease = library.fullPreviews.acquire(new URL(frame.url))!
      try {
        expect(frame).toMatchObject({ ...dimensions, format: 'rgba8-srgb' })
        expect(frame.renderId).toContain(HEIC_RENDER_VERSION)
        return patches(await readFile(lease.path))
      } finally {
        lease.release()
        await library.fullPreviews.release(token)
      }
    }
    const neutral = await preview()
    expectColors(neutral)
    await library.updateEdits(photo.id, { exposureEv: -1 }, 0)
    edited = await preview()
    expect(edited[2]).toBeLessThan(neutral[2] - 25)
  } finally {
    await t.close()
  }

  // A fresh device index has the portable edits but no Float32 cache to bypass HEIC decoding.
  const exporter = new ExportProcess(resolve('out/main/export-worker.js'), worker)
  const reopened = await setup(new PreviewProcess(worker), undefined, exporter)
  try {
    const { service } = reopened
    await service.openPaths([folder])
    const [photo] = service.list().photos
    expect((await service.getEdits(photo.id)).settings.exposureEv).toBe(-1)
    const output = join(reopened.root, 'Export')
    await mkdir(output)
    const destination = await service.exports.store.authorize(output)
    const preparation = await service.prepareExport([photo.id])
    expect(preparation.hdr).toBe(0)
    const task = await service.startExport({
      preparationId: preparation.id,
      destinationId: destination.id,
      action: 'high',
    })
    await expect
      .poll(() => service.listTasks().find((entry) => entry.id === task)?.finishedAt)
      .toBeTruthy()
    const file = service.exports.results(task).results[0]
    expect(file, file.message).toMatchObject({ status: 'exported' })
    expectColors(
      await jpeg(join(output, file.outputName!), dimensions.width, dimensions.height),
      edited,
    )
    expect(await readFile(path)).toEqual(await readFile(chart))
  } finally {
    await reopened.close()
  }
})

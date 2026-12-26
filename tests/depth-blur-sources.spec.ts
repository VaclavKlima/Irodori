import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { test, expect } from './electron.fixture'
import { activateButton } from './button.helpers'
import { importPhotos } from './import.helpers'
import { hdrJpegFixture } from './hdr-jpeg.helpers'
import {
  acceptanceHash,
  acceptedExport,
  completedTask,
  inspectAcceptedJpeg,
} from './professional-editing-acceptance.helpers'
import { registeredFixtureSource } from './folder-storage.helpers'
import { defaultExportOptions } from '../src/shared/export'
import { loadUltraHdr } from '../src/main/export/codec'
import { fromHalf, readGainJpeg } from './export-reference'
import type { DepthAction, DepthDraft } from '../src/shared/depth-blur'

for (const kind of ['gain-map JPEG', 'Sony RAW', 'v4 merge'] as const) {
  test(`keeps the original ${kind} and renders the same accepted depth across restart and frozen HDR and SDR exports`, async ({
    irodori,
  }, info) => {
    test.setTimeout(600000)
    const root = info.outputPath('input')
    await mkdir(root)
    const chart = kind === 'gain-map JPEG' ? await hdrJpegFixture(root) : undefined
    const paths = chart
      ? [chart.path]
      : kind === 'Sony RAW'
        ? [resolve('assets/tests/images/raw/sony-zv-1a/fog-dogs/originals/DSC03280.ARW')]
        : ['DSC03277.ARW', 'DSC03278.ARW', 'DSC03279.ARW'].map((name) =>
            resolve('assets/tests/images/raw/sony-zv-1a/forest-bracket/originals', name),
          )
    let { page, app } = irodori
    await importPhotos(app, page, paths, false, 'keyboard')
    await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
    const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
    let id = photos[0].id
    if (kind === 'v4 merge') {
      const ids = paths.map((path) => photos.find((photo) => path.endsWith(photo.filename))!.id)
      const review = await page.evaluate((ids) => window.irodori.createMergeReview(ids, 'hdr'), ids)
      const preview = await page.evaluate(
        (r) => window.irodori.requestMergePreview(r.id, r.revision),
        review,
      )
      expect(preview.recipe.version).toBe('sony-merge-v4')
      const job = await page.evaluate((r) => window.irodori.startMerge(r.id, r.revision), review)
      const completed = await completedTask(page, job)
      expect(completed.status, JSON.stringify(completed)).toBe('completed')
      id = completed.resultPhotoId!
    }
    const original = registeredFixtureSource(join(irodori.userDataDir, 'folder-library-v1'), id)
    const originalHash = await acceptanceHash(original)
    const open = () =>
      page.evaluate(
        async (id) =>
          window.irodori.openDepthBlur(
            id,
            (await window.irodori.getEdits(id)).revision,
            crypto.randomUUID(),
          ),
        id,
      )
    const act = (s: DepthDraft, a: DepthAction) =>
      page.evaluate(({ s, a }) => window.irodori.editDepthBlur(s, a), { s, a })
    const frame = (s: DepthDraft, rendition: 'hdr' | 'sdr') =>
      page.evaluate(
        async ({ s, rendition }) => {
          const token = crypto.randomUUID()
          try {
            const descriptor = await window.irodori.requestDepthBlurFrame(s, token, rendition)
            let highlight: number | undefined
            let footprint:
              { distinct: number; minimum: number; maximum: number; round: number } | undefined
            if (descriptor.linear?.hdr && descriptor.width === 321 && descriptor.height === 65) {
              const response = await fetch(descriptor.linear.url!)
              if (!response.ok) throw new Error('The native HDR sample could not be read.')
              const pixels = new Float32Array(await response.arrayBuffer())
              const red = (x: number, y: number) => pixels[(y * 321 + x) * 4]
              highlight = red(224, 32)
              // The authored chart goes through a lossy codec. Independently
              // integrate the decoded signal for the uniform far, round aperture.
              const used = new Set([highlight])
              let sum = highlight
              for (let i = 0; i < 192; i++) {
                const angle = i * 2.39996323,
                  r = 321 * 0.024 * Math.sqrt((i + 0.5) / 192)
                const x = 224 + Math.cos(angle) * r,
                  y = 32 + Math.sin(angle) * r
                const left = Math.floor(x),
                  top = Math.floor(y)
                for (const u of [left, left + 1])
                  for (const v of [top, top + 1]) {
                    const value = red(u, v)
                    used.add(value)
                    sum += value * (1 - Math.abs(x - u)) * (1 - Math.abs(y - v))
                  }
              }
              footprint = {
                distinct: used.size,
                minimum: Math.min(...used),
                maximum: Math.max(...used),
                round: sum / 193,
              }
            }
            return {
              highlight,
              footprint,
              hash: descriptor.linear!.sha256,
              hdr: !!descriptor.linear!.hdr,
              width: descriptor.width,
              height: descriptor.height,
            }
          } finally {
            await window.irodori.releaseFullPreview(token)
          }
        },
        { s, rendition },
      )
    let draft = await open()
    draft = (await act(draft, { kind: 'show', view: 'photo' })).draft!
    const neutral = await frame(draft, 'hdr')
    expect(neutral.hdr).toBe(true)
    const primary = chart ? await frame(draft, 'sdr') : undefined
    if (primary) expect(primary.hdr).toBe(false)
    // A uniform far field isolates one known and inspectable change from model-dependent depth.
    draft = (
      await act(draft, {
        kind: 'controls',
        controls: { ...draft.controls, far: 99, near: 100, background: 100 },
      })
    ).draft!
    if (chart)
      draft = (
        await act(draft, {
          kind: 'draw',
          stroke: {
            id: randomUUID(),
            mode: 'sampled',
            sampled: 0,
            points: [{ x: 160, y: 32 }],
            size: 800,
            feather: 0,
            strength: 100,
          },
        })
      ).draft!
    const blurred = await frame(draft, 'hdr')
    expect(blurred.hash).not.toBe(neutral.hash)
    if (chart) {
      expect(neutral.highlight).toBeCloseTo(4, 1)
      info.annotations.push({
        type: 'decoded-footprint',
        description: JSON.stringify({
          input: neutral.highlight,
          ...neutral.footprint,
          actual: blurred.highlight,
        }),
      })
      expect(draft.controls.style).toBe('round')
      expect.soft(blurred.highlight).toBeCloseTo(neutral.footprint!.round, 5)
      // Keep the original exact assertion as a failure, but still exercise
      // restart and both frozen exports instead of losing that evidence.
      expect.soft(blurred.highlight).toBe(neutral.highlight)
    }
    const blurredPrimary = chart ? await frame(draft, 'sdr') : undefined
    if (blurredPrimary) expect(blurredPrimary.hash).not.toBe(primary!.hash)
    await act(draft, { kind: 'apply' })
    ;({ page, app } = await irodori.restart(true))
    await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
    draft = await open()
    draft = (await act(draft, { kind: 'show', view: 'photo' })).draft!
    expect(await frame(draft, 'hdr')).toEqual(blurred)
    if (blurredPrimary) expect(await frame(draft, 'sdr')).toEqual(blurredPrimary)
    await act(draft, { kind: 'cancel' })
    const dest = join(irodori.userDataDir, 'depth-exports')
    await mkdir(dest)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, dest)
    const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
    const saved = await page.evaluate((id) => window.irodori.getEdits(id), id)
    for (const output of ['hdr', 'sdr'] as const) {
      const prepared = await page.evaluate((id) => window.irodori.prepareExport([id]), id)
      const job = await page.evaluate((request) => window.irodori.startExport(request), {
        preparationId: prepared.id,
        destinationId: grant!.id,
        action: 'custom' as const,
        options: {
          ...defaultExportOptions,
          output,
          quality: 100,
          metadata: 'none' as const,
          ...(chart
            ? {}
            : {
                size: {
                  mode: 'longest' as const,
                  edge: 640,
                  method: 'lanczos3' as const,
                },
              }),
          names: { mode: 'sequence' as const, prefix: output + '-' },
        },
      })
      // Change the live revision after the last job has accepted its immutable inputs.
      if (output === 'sdr')
        await page.evaluate((s) => window.irodori.undoEdit(s.photoId, s.revision), saved)
      const result = await completedTask(page, job)
      const { files, manifest } = acceptedExport(irodori.userDataDir, job)
      expect(
        result.status,
        JSON.stringify(files.map((f) => ({ status: f.status, reason: f.message }))),
      ).toBe('completed')
      expect(manifest.sources[0].processing.depthBlur!.edit).toEqual(saved.settings.depthBlur)
      const bytes = await readFile(join(dest, files[0].outputName!))
      if (output === 'hdr') {
        const encoded = readGainJpeg(bytes)
        expect(encoded.gain.byteLength).toBeGreaterThan(0)
        if (chart) {
          const decoded = (await loadUltraHdr()).inspect(bytes, 10)
          const value = (x: number) => fromHalf(decoded.pixels![(32 * decoded.stride! + x) * 4])
          // The fixture is itself a lossy gain-map JPEG. Compare each encoding step with its actual input.
          const plateau = {
            decodedInput: neutral.highlight,
            working: blurred.highlight,
            output: value(224),
          }
          expect(value(224), JSON.stringify(plateau)).toBeCloseTo(blurred.highlight!, 1)
          await inspectAcceptedJpeg(
            join(dest, files[0].outputName!),
            true,
            chart.width,
            chart.height,
          )
          const peakRecord = info.outputPath('decoded-highlight.json')
          await writeFile(peakRecord, JSON.stringify(plateau) + '\n')
          await info.attach('decoded-highlight', {
            path: peakRecord,
            contentType: 'application/json',
          })
        }
      }
      if (chart) {
        const pixels = await sharp(bytes).removeAlpha().raw().toBuffer()
        expect(pixels[(32 * 321 + 160) * 3]).toBeCloseTo(170, -0.5)
        expect(pixels[(32 * 321 + 191) * 3]).toBeGreaterThan(173)
      }
    }
    expect(await acceptanceHash(original)).toBe(originalHash)
  })
}

import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { ExportProcess } from '../src/main/export/process'
import { hashFile } from '../src/main/export/files'
import { PreviewProcess } from '../src/main/preview-process'
import { defaultExportOptions } from '../src/shared/export'
import { PhotoLibrary } from './photo-library.helpers'

function profile(path: string) {
  const preview = resolve('out/main/preview-worker.js')
  const args: ConstructorParameters<typeof PhotoLibrary> = [
    path,
    new PreviewProcess(preview),
    () => {},
  ]
  args[15] = new ExportProcess(resolve('out/main/export-worker.js'), preview)
  args[16] = new PreviewProcess(preview)
  return new PhotoLibrary(...args)
}

async function exportPixels(library: PhotoLibrary, folder: string, output: string) {
  const registration = library.listFolders().find((row) => row.path === folder)!
  const [id] = library.folderPhotoIds(registration.id)
  const preparation = await library.prepareExport([id])
  const grant = await library.exports.store.authorize(output)
  const task = await library.startExport({
    preparationId: preparation.id,
    destinationId: grant.id,
    action: 'custom',
    options: { ...defaultExportOptions, output: 'sdr' },
  })
  await expect
    .poll(() => library.listTasks().find((entry) => entry.id === task)?.finishedAt)
    .toBeTruthy()
  const file = library.exports.results(task).results[0]
  expect(file, file.message).toMatchObject({ status: 'exported' })
  return createHash('sha256')
    .update(await sharp(join(output, file.outputName!)).raw().toBuffer())
    .digest('hex')
}

test('a fresh device index reproduces each independently edited JPEG export after a drive remount', async () => {
  const root = await mkdtemp(join(tmpdir(), 'irodori-folder-export-'))
  const internal = join(root, 'Internal'),
    drive = join(root, 'Drive'),
    moved = join(root, 'Remounted'),
    output = join(root, 'Output')
  const source = resolve('tests/fixtures/photos/alpine-lake.jpg')
  let library = profile(join(root, 'profile-one'))
  try {
    for (const folder of [internal, drive, output]) await mkdir(folder)
    for (const folder of [internal, drive]) await cp(source, join(folder, 'Lake.jpg'))
    await library.open()
    await library.openPaths([internal, drive])
    for (const [index, folder] of [internal, drive].entries()) {
      const location = library.listFolders().find((row) => row.path === folder)!
      const [id] = library.folderPhotoIds(location.id)
      await library.updateEdits(id, { exposureEv: index ? -1 : 1 }, 0)
    }
    const before = [
      await exportPixels(library, internal, output),
      await exportPixels(library, drive, output),
    ]
    expect(before[0]).not.toBe(before[1])
    await library.close()
    await rename(drive, moved)
    library = profile(join(root, 'profile-two'))
    await library.open()
    await library.openPaths([internal, moved])
    expect([
      await exportPixels(library, internal, output),
      await exportPixels(library, moved, output),
    ]).toEqual(before)
    for (const folder of [internal, moved])
      expect(await hashFile(join(folder, 'Lake.jpg'))).toBe(await hashFile(source))
    for (const name of ['profile-one', 'profile-two'])
      expect(await readdir(join(root, name, 'originals'))).toEqual([])
  } finally {
    await library.close()
    await rm(root, { recursive: true, force: true })
  }
})

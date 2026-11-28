import { randomUUID } from 'node:crypto'
import { createImportStaging, recoverImportStaging } from '../src/main/import-staging'
import { durableJson } from '../src/main/merge/store'
import { test, expect } from '@playwright/test'
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { setup, scan, commit } from './library.helpers'
import { PORTABLE_SETTINGS_FILE } from '../src/main/portable-folder'
import { hashFile, identity } from '../src/main/export/files'

const image = resolve('tests/fixtures/photos/alpine-lake.jpg')
const differentImage = resolve('tests/fixtures/photos/mountain-ridge.jpg')

test('opens same-name original files independently and a fresh profile restores portable history after remount', async () => {
  const a = await setup(),
    b = await setup()
  try {
    const folders = [join(a.root, 'Internal'), join(a.root, 'External')]
    for (const folder of folders) {
      await mkdir(folder)
      await copyFile(image, join(folder, 'photo.jpg'))
    }
    const nested = join(folders[1], 'nested')
    await mkdir(nested)
    await copyFile(differentImage, join(nested, 'nested.jpg'))
    await a.service.openPaths(folders)
    expect(a.service.list().total).toBe(2)
    expect(await readdir(nested)).toEqual(['nested.jpg'])
    for (const [index, folder] of folders.entries()) {
      const f = a.service.listFolders().find((row) => row.path === folder)!
      const [id] = a.service.folderPhotoIds(f.id)
      await a.service.updateEdits(id, { exposureEv: index + 1 }, 0)
    }
    const mounted = join(a.root, 'Remounted')
    await rename(folders[1], mounted)
    await a.service.refreshFolders()
    expect(a.service.list().photos.find((p) => p.sourceStatus === 'offline')).toBeDefined()
    const old = a.service.listFolders().find((f) => f.path === folders[1])!
    await a.service.openPaths([mounted])
    expect(a.service.listFolders().find((folder) => folder.id === old.id)?.path).toBe(mounted)
    expect(a.service.list().total).toBe(2)
    expect(a.service.list().photos.every((p) => p.sourceStatus === 'online')).toBe(true)
    await b.service.openPaths([folders[0], mounted])
    for (const [index, folder] of [folders[0], mounted].entries()) {
      const f = b.service.listFolders().find((row) => row.path === folder)!
      const [id] = b.service.folderPhotoIds(f.id)
      const restored = await b.service.getEdits(id)
      expect(restored).toMatchObject({ canUndo: true, settings: { exposureEv: index + 1 } })
      expect((await b.service.undoEdit(id, restored.revision)).settings.exposureEv).toBe(0)
      expect(await hashFile(join(folder, 'photo.jpg'))).toBe(await hashFile(image))
    }
    const expectedHash = await hashFile(image)
    for (const profile of [a.service.root, b.service.root]) {
      for (const entry of await readdir(profile, { recursive: true, withFileTypes: true })) {
        if (entry.isFile())
          expect(await hashFile(join(entry.parentPath, entry.name))).not.toBe(expectedHash)
      }
    }
    expect(await readdir(join(a.root, 'library', 'originals'))).toEqual([])
    expect(await readdir(join(b.root, 'library', 'originals'))).toEqual([])
    await b.service.openPaths([mounted], true)
    expect(b.service.list().total).toBe(3)
  } finally {
    await b.close()
    await a.close()
  }
})

test('imports independently edited copies, preserves card bytes, numbers conflicts and keeps destination edits on repeat', async () => {
  const t = await setup()
  try {
    const card = join(t.root, 'card'),
      dest = join(t.root, 'shoot')
    await mkdir(card)
    await mkdir(dest)
    const source = join(card, 'photo.jpg')
    await copyFile(image, source)
    await copyFile(differentImage, join(dest, 'photo.jpg'))
    await t.service.openPaths([source])
    const sourceId = t.service.list().photos[0].id
    await t.service.updateEdits(sourceId, { exposureEv: 1 }, 0)
    const importOnce = async () => {
      const review = await scan(t.service, [source])
      await t.service.setImportDestination(review, dest)
      await commit(t.service, review)
      return t.service.review(review)
    }
    expect((await importOnce()).imported).toBe(1)
    const copy = t.service.list().photos.find((p) => p.id !== sourceId)!
    expect(copy.filename).toBe('photo (2).jpg')
    expect(await t.service.getEdits(copy.id)).toMatchObject({
      settings: { exposureEv: 1 },
      canUndo: true,
    })
    await t.service.updateEdits(
      copy.id,
      { exposureEv: 2 },
      (await t.service.getEdits(copy.id)).revision,
    )
    expect((await importOnce()).duplicates).toBe(1)
    expect((await t.service.getEdits(copy.id)).settings.exposureEv).toBe(2)
    expect((await t.service.getEdits(sourceId)).settings.exposureEv).toBe(1)
    expect(await hashFile(source)).toBe(await hashFile(join(dest, copy.filename)))
    expect(await hashFile(join(dest, 'photo.jpg'))).toBe(await hashFile(differentImage))
    expect((await readdir(dest)).sort()).toEqual(
      [PORTABLE_SETTINGS_FILE, 'photo (2).jpg', 'photo.jpg'].sort(),
    )
    const task = t.service.deletePhotos([copy.id])
    await expect
      .poll(() => t.service.listTasks().find((t) => t.id === task)?.status)
      .toBe('completed')
    await t.service.openPaths([join(dest, copy.filename)])
    const added = t.service.list().photos.find((p) => p.filename === copy.filename)!
    expect((await t.service.getEdits(added.id)).settings.exposureEv).toBe(2)
  } finally {
    await t.close()
  }
})

test('protects read-only settings, byte replacements and independently mounted folder copies', async () => {
  const t = await setup()
  try {
    const folder = join(t.root, 'original'),
      clone = join(t.root, 'clone')
    await mkdir(folder)
    const path = join(folder, 'photo.jpg')
    await copyFile(image, path)
    await t.service.openPaths([path])
    const original = t.service.list().photos[0]
    await t.service.updateEdits(original.id, { exposureEv: 1 }, 0)
    await cp(folder, clone, { recursive: true })
    await t.service.openPaths([clone])
    const copy = t.service.list().photos.find((p) => p.id !== original.id)!
    await t.service.updateEdits(copy.id, { exposureEv: 2 }, 1)
    const settings = join(folder, PORTABLE_SETTINGS_FILE)
    const saved = await readFile(settings)
    await chmod(settings, 0o444)
    await t.service.refreshFolders()
    expect(t.service.list().photos.find((p) => p.id === original.id)?.sourceStatus).toBe(
      'read-only',
    )
    await expect(t.service.updateEdits(original.id, { exposureEv: 3 }, 1)).rejects.toThrow(
      /read.only/,
    )
    expect(await readFile(settings)).toEqual(saved)
    await chmod(settings, 0o600)
    await writeFile(join(clone, basename(path)), await readFile(differentImage))
    await t.service.refreshFolders()
    expect(t.service.list().photos.find((p) => p.id === copy.id)?.sourceStatus).toBe('changed')
    await expect(t.service.updateEdits(copy.id, { exposureEv: 3 }, 2)).rejects.toThrow(
      /changed|unavailable/i,
    )
  } finally {
    await t.close()
  }
})

test('reads an uninitialized read-only folder, then saves when write access returns', async () => {
  const t = await setup()
  const folder = join(t.root, 'read-only')
  try {
    await mkdir(folder)
    await copyFile(image, join(folder, 'photo.jpg'))
    await chmod(folder, 0o555)
    await t.service.openPaths([folder])
    const photo = t.service.list().photos[0]
    expect(photo.sourceStatus).toBe('read-only')
    expect(await readdir(folder)).toEqual(['photo.jpg'])
    expect((await t.service.getEdits(photo.id)).revision).toBe(0)
    await expect(t.service.updateEdits(photo.id, { exposureEv: 1 }, 0)).rejects.toThrow(/read.only/)
    await chmod(folder, 0o755)
    await t.service.refreshFolders()
    expect((await t.service.updateEdits(photo.id, { exposureEv: 1 }, 0)).revision).toBe(1)
    expect(await readdir(folder)).toContain(PORTABLE_SETTINGS_FILE)
  } finally {
    await chmod(folder, 0o755)
    await t.close()
  }
})

test('recovers only owned staging and incomplete exclusive copies after destination reconnection', async () => {
  const t = await setup()
  try {
    const dest = join(t.root, 'drive'),
      detached = dest + '-offline'
    await mkdir(dest)
    const scratch = await createImportStaging(t.service.root, dest, randomUUID())
    const candidate = join(scratch.path, randomUUID())
    await mkdir(candidate)
    const staged = join(candidate, 'original.jpg')
    await copyFile(image, staged)
    const file = join(dest, 'shot.jpg')
    await writeFile(file, (await readFile(staged)).subarray(0, 128))
    await durableJson(join(candidate, 'publishing.json'), {
      filename: 'shot.jpg',
      staged: 'original.jpg',
      identity: identity(await stat(file)),
      hash: await hashFile(staged),
    })
    const unrelated = join(dest, 'untouched.jpg')
    await copyFile(differentImage, unrelated)
    await rename(dest, detached)
    await recoverImportStaging(t.service.root)
    expect(await readFile(join(detached, 'shot.jpg'))).toHaveLength(128)
    await rename(detached, dest)
    await recoverImportStaging(t.service.root)
    expect(await readdir(dest)).toEqual(['untouched.jpg'])
    expect(await hashFile(unrelated)).toBe(await hashFile(differentImage))
  } finally {
    await t.close()
  }
})

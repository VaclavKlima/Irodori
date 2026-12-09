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
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { setup, scan, commit } from './library.helpers'
import { PORTABLE_SETTINGS_FILE } from '../src/main/portable-folder'
import { hashFile, identity } from '../src/main/export/files'
import { PreviewEngine } from '../src/main/preview-engine'
import { gate } from './camera-import.helpers'

const image = resolve('tests/fixtures/photos/alpine-lake.jpg')
const differentImage = resolve('tests/fixtures/photos/mountain-ridge.jpg')

test('discovers only new originals directly in opted-in folders, including an initially empty folder', async () => {
  const t = await setup()
  try {
    const watch = join(t.root, 'Screenshots'),
      other = join(t.root, 'Other')
    await mkdir(join(watch, 'nested'), { recursive: true })
    await mkdir(other)
    await t.service.openPaths([watch, other])
    const location = t.service.listFolders().find((f) => f.path === watch)!
    expect(location.watching).toBe(false)
    const original = join(watch, 'new.JPG')
    await copyFile(image, original)
    await copyFile(image, join(watch, '.hidden.jpg'))
    await copyFile(image, join(watch, 'nested', 'nested.jpg'))
    await copyFile(image, join(other, 'other.jpg'))
    await symlink(join(other, 'other.jpg'), join(watch, 'link.jpg'))
    await writeFile(join(watch, 'pending.png'), '')
    await writeFile(join(watch, 'game.log'), 'not a photograph')
    await t.service.folderDiscovery.check()
    expect(t.service.list().total).toBe(0)
    await expect(t.service.setFolderWatching(other, true)).rejects.toThrow('Unknown photo folder')
    await t.service.setFolderWatching(location.id, true)
    await Promise.all([t.service.folderDiscovery.check(), t.service.folderDiscovery.check()])
    const [photo] = t.service.list().photos
    expect(t.service.list().total).toBe(1)
    expect(photo).toMatchObject({
      filename: 'new.JPG',
      folderId: location.id,
      sourceSha256: await hashFile(original),
    })
    expect(await readdir(join(t.service.root, 'originals'))).toEqual([])
    const added = () => t.service.listTasks().filter((task) => task.title.startsWith('Added '))
    expect(added().map((task) => task.title)).toEqual(['Added 1 photo from Screenshots'])

    await t.service.updateEdits(photo.id, { exposureEv: 1 }, 0)
    const deletion = t.service.deletePhotos([photo.id])
    await expect
      .poll(() => t.service.listTasks().find((task) => task.id === deletion)?.status)
      .toBe('completed')
    await t.service.folderDiscovery.check()
    expect(t.service.list().total).toBe(0)
    expect(added()).toHaveLength(1)
    expect(await hashFile(original)).toBe(await hashFile(image))
    await t.service.openPaths([original])
    expect((await t.service.getEdits(t.service.list().photos[0].id)).settings.exposureEv).toBe(1)

    // Use the real periodic owner on a shorter clock; no renderer focus/refresh or explicit
    // scan after the game writes this file.
    t.service.folderDiscovery.start(100)
    await t.service.folderDiscovery.check()
    await copyFile(differentImage, join(watch, 'next.jpg'))
    await expect.poll(() => added().length).toBe(2)
    await t.service.setFolderWatching(location.id, false)
    await copyFile(image, join(watch, 'after-disable.jpg'))
    await t.service.folderDiscovery.check()
    expect(t.service.list().total).toBe(2)
  } finally {
    await t.close()
  }
})

test('retries a file changed during preview, rejects another drive at the same path and catches up on reconnect', async () => {
  const engine = new PreviewEngine()
  const preparing = gate(),
    finish = gate()
  const t = await setup({
    async process(path, output, signal) {
      preparing.release()
      await finish.promise
      return engine.process(path, output, signal)
    },
    close: () => engine.close(),
  })
  try {
    const watch = join(t.root, 'Drive'),
      offline = watch + '-offline'
    await mkdir(watch)
    await t.service.openPaths([watch])
    const [{ id }] = t.service.listFolders()
    await t.service.setFolderWatching(id, true)
    const path = join(watch, 'game.jpg')
    await copyFile(image, path)
    const scan = t.service.folderDiscovery.check()
    await preparing.promise
    await copyFile(differentImage, path)
    finish.release()
    await scan
    expect(t.service.list().total).toBe(0)
    expect(t.service.listTasks().some((task) => task.title.startsWith('Added '))).toBe(false)
    await rename(watch, offline)
    await t.service.folderDiscovery.check()
    await mkdir(watch)
    await copyFile(image, join(watch, 'unrelated.jpg'))
    await t.service.folderDiscovery.check()
    expect(await readdir(watch)).toEqual(['unrelated.jpg'])
    expect(t.service.list().total).toBe(0)
    await rename(watch, watch + '-other')
    await rename(offline, watch)
    await t.service.folderDiscovery.check()
    expect(t.service.list().photos).toMatchObject([
      { filename: 'game.jpg', sourceSha256: await hashFile(differentImage) },
    ])
    expect(t.service.listTasks().filter((task) => task.title.startsWith('Added '))).toHaveLength(1)
  } finally {
    finish.release()
    await t.close()
  }
})

test('turning watching off or quitting aborts an in-flight decode without publishing a photo or notification', async () => {
  let preparing = gate()
  const t = await setup({
    async process(_path, _output, signal) {
      preparing.release()
      return new Promise<never>((_resolve, reject) => {
        signal.throwIfAborted()
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
    async close() {},
  })
  try {
    const watch = join(t.root, 'Screenshots')
    await mkdir(watch)
    await t.service.openPaths([watch])
    const [{ id }] = t.service.listFolders()
    await copyFile(image, join(watch, 'writing.jpg'))
    for (const action of ['disable', 'quit']) {
      preparing = gate()
      await t.service.setFolderWatching(id, true)
      const scan = t.service.folderDiscovery.check()
      await preparing.promise
      if (action === 'disable') await t.service.setFolderWatching(id, false)
      else t.service.stopAdmission()
      await scan
      expect(t.service.list().total).toBe(0)
      expect(t.service.listTasks().some((task) => task.title.startsWith('Added '))).toBe(false)
      expect(await readdir(join(t.service.root, 'staging'))).toEqual([])
    }
  } finally {
    await t.close()
  }
})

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

test('a replaced import destination keeps its own edits and the displaced folder can be located later', async () => {
  const t = await setup(),
    other = await setup()
  try {
    const raw = join(t.root, 'Raw'),
      previous = join(t.root, 'previous'),
      incoming = join(t.root, 'incoming')
    for (const [directory, fixture] of [
      [raw, image],
      [incoming, differentImage],
    ]) {
      await mkdir(directory)
      await copyFile(fixture, join(directory, 'same.jpg'))
    }
    await t.service.openPaths([raw])
    const [original] = t.service.list().photos
    await t.service.updateEdits(original.id, { exposureEv: 1 }, 0)
    await other.service.openPaths([incoming])
    await other.service.updateEdits(other.service.list().photos[0].id, { exposureEv: -1 }, 0)
    await rename(raw, previous)
    await rename(incoming, raw)
    const session = await scan(t.service, [image])
    const before = t.service.review(session).destination
    const settings = join(raw, PORTABLE_SETTINGS_FILE)
    const bytes = await readFile(settings)
    expect(await t.service.setImportDestination(session, raw, async () => null)).toBe(false)
    expect(t.service.review(session).destination).toEqual(before)
    expect(await readFile(settings)).toEqual(bytes)
    let prompts = 0
    expect(
      await t.service.setImportDestination(session, raw, async (conflict) => {
        expect(conflict.directory).toBe(raw)
        expect(conflict.foundSettingsId).not.toBeNull()
        prompts++
        return 'open-as-new'
      }),
    ).toBe(true)
    await commit(t.service, session)
    expect(t.service.review(session).imported).toBe(1)
    expect(prompts).toBe(1)
    await t.service.openPaths([raw])
    const newPhoto = t.service
      .list()
      .photos.find((p) => p.filename === 'same.jpg' && p.id !== original.id)!
    expect(newPhoto.folderId).not.toBe(original.folderId)
    expect((await t.service.getEdits(newPhoto.id)).settings.exposureEv).toBe(-1)
    expect(t.service.list().photos.find((p) => p.id === original.id)?.sourceStatus).toBe('offline')
    await expect(t.service.updateEdits(original.id, { exposureEv: 2 }, 1)).rejects.toThrow(
      /offline/i,
    )
    await t.service.locateFolder(original.folderId!, previous)
    expect(t.service.list().photos.find((p) => p.id === original.id)?.sourceStatus).toBe('online')
    expect((await t.service.getEdits(original.id)).settings.exposureEv).toBe(1)
    expect(await hashFile(join(raw, 'same.jpg'))).toBe(await hashFile(differentImage))
    expect(await hashFile(join(previous, 'same.jpg'))).toBe(await hashFile(image))
  } finally {
    await other.close()
    await t.close()
  }
})

test('never resets damaged settings or accepts a stale confirmation; Locate continues in the original folder', async () => {
  const t = await setup()
  try {
    const raw = join(t.root, 'Raw'),
      moved = join(t.root, 'moved'),
      side = join(raw, PORTABLE_SETTINGS_FILE)
    await mkdir(raw)
    await copyFile(image, join(raw, 'photo.jpg'))
    await t.service.openPaths([raw])
    const [original] = t.service.list().photos
    await rename(raw, moved)
    await mkdir(raw)
    await writeFile(side, 'unrecognized settings')
    await expect(
      t.service.openPaths([raw], false, async () => {
        throw new Error('Damaged settings must not offer replacement.')
      }),
    ).rejects.toThrow('Cannot open folder settings')
    expect(await readFile(side, 'utf8')).toBe('unrecognized settings')
    await rm(side)
    await expect(
      t.service.openPaths([raw], false, async () => {
        // The original settings reappear while the question is open.
        await copyFile(join(moved, PORTABLE_SETTINGS_FILE), side)
        return 'open-as-new'
      }),
    ).rejects.toThrow('changed while you were choosing')
    expect(t.service.listFolders()).toHaveLength(1)
    expect(await readFile(side)).toEqual(await readFile(join(moved, PORTABLE_SETTINGS_FILE)))
    await rm(side)
    await expect(t.service.openPaths([raw], false, async () => ({ locate: raw }))).rejects.toThrow(
      'matching Irodori settings',
    )
    expect(await t.service.openPaths([raw], false, async () => ({ locate: moved }))).toEqual({
      folderId: original.folderId,
    })
    expect(t.service.listFolders()).toMatchObject([{ id: original.folderId, path: moved }])
    expect(t.service.list().photos).toMatchObject([{ id: original.id, sourceStatus: 'online' }])
    expect(await readdir(raw)).toEqual([])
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

import { beforeFixtureRemoval } from './folder-storage.helpers'
import { processingMetadata } from '../src/main/processing/metadata'
import { expect, test } from '@playwright/test'
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PhotoLibrary } from './photo-library.helpers'
import type { PreviewProcessor } from '../src/main/preview-types'

const fixture = resolve('tests/fixtures/photos/alpine-lake.jpg')
const preview: PreviewProcessor = {
  process: async (_path, output) => {
    await copyFile(fixture, join(output, 'thumb.jpg'))
    await copyFile(fixture, join(output, 'preview.jpg'))
    return {
      processing: processingMetadata({}),
      metadata: { width: 1200, height: 800 },
      source: 'image',
    }
  },
  close: async () => {},
}
async function setup(beforeRemoval?: (id: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'irodori-delete-'))
  const service = new PhotoLibrary(join(root, 'library'), preview, () => {}, undefined, undefined)
  await service.open()
  if (beforeRemoval) beforeFixtureRemoval(service.catalogCommands, beforeRemoval)
  return {
    root,
    service,
    close: async () => {
      await service.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}
async function populate(service: PhotoLibrary, root: string, count = 3) {
  const sources: string[] = []
  for (let index = 0; index < count; index++) {
    const path = join(root, `photo-${index}.jpg`)
    await writeFile(path, `photo ${index}`)
    sources.push(path)
  }
  const session = await service.scan(sources, true)
  await expect.poll(() => service.review(session).phase).toBe('review')
  service.importSelected(session)
  await expect.poll(() => service.review(session).phase).toBe('complete')
  return sources
}
async function finished(service: PhotoLibrary, id: string) {
  await expect
    .poll(() => service.listTasks().find((task) => task.id === id)?.status)
    .not.toMatch(/^(running|cancelling)$/)
  return service.listTasks().find((task) => task.id === id)!
}

test('removes local membership, preserves sources and destination files, reports fixed totals and allows reimport', async () => {
  const t = await setup()
  try {
    const sources = await populate(t.service, t.root)
    const photos = t.service.list().photos
    expect(() => t.service.deletePhotos(['../source'])).toThrow('Invalid photo selection')
    const id = t.service.deletePhotos([photos[0].id, photos[0].id, photos[1].id])!
    expect(await finished(t.service, id)).toMatchObject({
      kind: 'delete',
      status: 'completed',
      items: { completed: 2, total: 2 },
      progress: { completed: 2, total: 2 },
    })
    expect(t.service.list().photos.map((photo) => photo.id)).toEqual([photos[2].id])
    for (const photo of photos)
      expect(await readFile(join(t.root, 'imported-photos', photo.filename), 'utf8')).toBe(
        'photo ' + photo.filename.match(/\d+/)?.[0],
      )
    await expect(readdir(join(t.root, 'library', 'removed'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
    for (let index = 0; index < sources.length; index++)
      expect(await readFile(sources[index], 'utf8')).toBe(`photo ${index}`)
    const review = await t.service.scan(sources, true)
    await expect.poll(() => t.service.review(review).phase).toBe('review')
    expect(t.service.review(review)).toMatchObject({ unchecked: 3, duplicates: 0 })
    expect(t.service.deletePhotos([photos[0].id])).toBeNull()
  } finally {
    await t.close()
  }
})

test('a catalog failure retains membership and allows the remaining batch to complete', async () => {
  let attempts = 0
  const t = await setup(async () => {
    if (++attempts === 1) throw new Error('Membership write failed.')
  })
  try {
    await populate(t.service, t.root)
    const photos = t.service.list().photos
    const id = t.service.deletePhotos(photos.map((photo) => photo.id))!
    expect(await finished(t.service, id)).toMatchObject({
      status: 'failed',
      errorCount: 1,
      items: { completed: 2, total: 3 },
      progress: { completed: 3, total: 3 },
    })
    expect(t.service.list().photos).toEqual([photos[0]])
    expect(await readFile(join(t.root, 'imported-photos', photos[0].filename), 'utf8')).toBe(
      'photo 2',
    )
    expect(t.service.taskErrors(id)).toEqual({
      total: 1,
      errors: [{ filename: 'photo-2.jpg', message: 'Membership write failed.' }],
    })
    await expect(readdir(join(t.root, 'library', 'removed'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  } finally {
    await t.close()
  }
})

test('cancellation waits for the current membership commit and queues subsequent confirmed removal', async () => {
  let release!: () => void
  let entered!: () => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const t = await setup(async () => {
    entered()
    await gate
  })
  try {
    await populate(t.service, t.root)
    const photos = t.service.list().photos
    const id = t.service.deletePhotos(photos.map((photo) => photo.id))!
    await started
    await expect(t.service.scan([fixture], true)).rejects.toThrow('Finish or cancel')
    const queued = t.service.deletePhotos([photos[1].id])!
    const queuedCancellation = t.service.cancelTask(queued)
    expect(await readFile(t.service.imagePath(photos[0].previewUrl)!)).toEqual(
      await readFile(fixture),
    )
    const cancel = t.service.cancelTask(id)
    expect(t.service.listTasks().find((task) => task.id === id)?.status).toBe('cancelling')
    release()
    await Promise.all([cancel, queuedCancellation])
    expect(await finished(t.service, queued)).toMatchObject({
      status: 'cancelled',
      items: { completed: 0 },
      progress: { completed: 0 },
    })
    expect(await finished(t.service, id)).toMatchObject({
      status: 'cancelled',
      items: { completed: 1, total: 3 },
    })
    expect(t.service.list().total).toBe(2)
    await expect(readdir(join(t.root, 'library', 'removed'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  } finally {
    release()
    await t.close()
  }
})

test('membership removal survives restart and explicit reopening restores the portable edits', async () => {
  const t = await setup()
  try {
    await populate(t.service, t.root, 1)
    const photo = t.service.list().photos[0]
    await t.service.updateEdits(photo.id, { exposureEv: 0.5 }, 0)
    await finished(t.service, t.service.deletePhotos([photo.id])!)
    await t.service.close()
    const reopened = new PhotoLibrary(join(t.root, 'library'), preview, () => {})
    await reopened.open()
    try {
      expect(reopened.list().total).toBe(0)
      await reopened.openPaths([join(t.root, 'imported-photos', photo.filename)])
      expect(await reopened.getEdits(reopened.list().photos[0].id)).toMatchObject({
        settings: { exposureEv: 0.5 },
        canUndo: true,
      })
    } finally {
      await reopened.close()
    }
  } finally {
    await t.close()
  }
})

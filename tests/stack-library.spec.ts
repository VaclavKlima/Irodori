import { inspectPortableFolder } from '../src/main/portable-folder'
import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeFixtureRemoval } from './folder-storage.helpers'
import { CATALOG_VERSION } from '../src/main/catalog/editing-migration'
import type { MergeManifest } from '../src/shared/merge'
import { stackFixture, finishTask } from './stack.helpers'
import { sequenceMetadata } from './capture.helpers'

function relation(
  resultId: string,
  ids: string[],
  photo: import('../src/shared/contracts').Photo,
): MergeManifest {
  // This catalog-only fixture exercises grouping, never the pixel/provenance validator.
  return {
    photo: { ...photo, id: resultId, assetKind: 'derived' },
    recipe: { sources: ids.map((id) => ({ id })) },
  } as MergeManifest
}

test('manual grouping, cover, order and expansion persist independently of flat enumeration', async () => {
  const t = await stackFixture()
  try {
    const ids = t.photos.slice(0, 3).map((p) => p.id)
    t.capture(0, sequenceMetadata(1, '2026-10-04T14:42:32.240'))
    t.capture(1, sequenceMetadata(2, '2026-10-04T14:42:32.080'))
    const initialFlat = t.library.list()
    const stack = await t.library.groupPhotos(ids, ids[2], t.library.listStacks().revision)
    expect(stack).toMatchObject({ coverId: ids[2], count: 3, expanded: false, origin: 'manual' })
    expect(t.library.getStackMembers(stack.id).photos.map((p) => p.id)).toEqual([
      ids[2],
      ids[1],
      ids[0],
    ])
    expect(t.library.listGallery()).toMatchObject({ total: 3, storedTotal: 5 })
    expect(t.library.list()).toEqual(initialFlat)
    await expect(t.library.groupPhotos(ids, ids[0], 0)).rejects.toThrow('Stale')
    await expect(
      t.library.groupPhotos([ids[0], t.photos[3].id], ids[0], t.library.listStacks().revision),
    ).rejects.toThrow('ungrouped')
    await expect(
      t.library.setStackExpanded(stack.id, true, undefined as unknown as number),
    ).rejects.toThrow('revision')
    const expanded = await t.library.setStackExpanded(stack.id, true, stack.revision)
    await expect(t.library.setStackCover(stack.id, ids[0], stack.revision)).rejects.toThrow('Stale')
    const changed = await t.library.setStackCover(stack.id, ids[0], expanded.revision)
    await t.restart()
    expect(t.library.getPhotoStack(ids[1])).toEqual(changed)
    expect(t.library.listGallery().total).toBe(5)
    expect(await readFile(join(t.root, 'photos', t.photos[0].filename), 'utf8')).toBe('original-0')
    const removed = (await t.library.removeFromStack(ids[1], changed.revision))!
    expect(removed.count).toBe(2)
    expect(t.library.getPhotoStack(ids[1])).toBeNull()
    await t.library.removeFromStack(ids[2], removed.revision)
    expect(t.library.listStacks().stacks).toEqual([])
  } finally {
    await t.close()
  }
})

test('mixed capture and import timestamps form a deterministic order when covers change', async () => {
  const t = await stackFixture(5)
  try {
    const ids = t.photos.map((p) => p.id)
    t.db
      .prepare('UPDATE photos SET photo = ? WHERE id = ?')
      .run(JSON.stringify({ ...t.photos[0], capturedAt: '2026-10-04T12:00:02Z' }), ids[0])
    t.capture(2, sequenceMetadata(1, '2026-10-04T12:00:00.0060'))
    const stack = await t.library.groupPhotos(
      [ids[3], ids[0], ids[1], ids[2], ids[4]],
      ids[4],
      t.library.listStacks().revision,
    )
    expect(t.library.getStackMembers(stack.id).photos.map((p) => p.id)).toEqual([
      ids[4],
      ids[2],
      ids[1],
      ids[0],
      ids[3],
    ])
    const changed = await t.library.setStackCover(stack.id, ids[0], stack.revision)
    const restored = await t.library.setStackCover(stack.id, ids[4], changed.revision)
    await t.restart()
    expect(t.library.getPhotoStack(ids[0])).toEqual(restored)
    expect(t.library.getStackMembers(stack.id).photos.map((p) => p.id)).toEqual([
      ids[4],
      ids[2],
      ids[1],
      ids[0],
      ids[3],
    ])
  } finally {
    await t.close()
  }
})

test('current merge relationships union complete stacks and persist, with newest cover and actual recipe counts', async () => {
  const t = await stackFixture(8)
  try {
    const ids = t.photos.map((p) => p.id)
    await t.library.groupPhotos(ids.slice(0, 3), ids[0], t.library.listStacks().revision)
    await t.library.groupPhotos(ids.slice(3, 6), ids[3], t.library.listStacks().revision)
    const first = relation(ids[6], [ids[0], ids[3]], t.photos[6])
    const second = relation(ids[7], [ids[1], ids[4]], t.photos[7])
    for (const manifest of [first, second]) {
      t.db
        .prepare('UPDATE photos SET photo = ? WHERE id = ?')
        .run(JSON.stringify(manifest.photo), manifest.photo.id)
      t.db
        .prepare('INSERT INTO derived_assets VALUES (?, ?)')
        .run(manifest.photo.id, JSON.stringify(manifest))
      t.store.attachMerge(manifest)
    }
    await t.restart()
    const stack = t.library.listStacks().stacks[0]
    expect(t.library.listStacks().stacks).toHaveLength(1)
    expect(stack).toMatchObject({ coverId: ids[7], count: 8, origin: 'merge', expanded: false })
    expect(t.library.listGallery().entries[0]).toMatchObject({
      photo: { id: ids[7] },
      mergeSourceCount: 2,
    })
    const changed = await t.library.setStackCover(stack.id, ids[0], stack.revision)
    await t.library.ungroupStack(stack.id, changed.revision)
    await t.restart()
    expect(t.library.listStacks().stacks).toEqual([])
    expect(t.db.prepare('PRAGMA user_version').get()).toMatchObject({
      user_version: CATALOG_VERSION,
    })
  } finally {
    await t.close()
  }
})

test('deleting a cover promotes the newest surviving result, then an ordered original, dissolving small stacks', async () => {
  const t = await stackFixture(5)
  try {
    const ids = t.photos.map((p) => p.id)
    for (const index of [3, 4])
      t.db
        .prepare('UPDATE photos SET photo = ? WHERE id = ?')
        .run(JSON.stringify({ ...t.photos[index], assetKind: 'derived' }), ids[index])
    const stack = await t.library.groupPhotos(ids, ids[0], t.library.listStacks().revision)
    expect((await finishTask(t.library, t.library.deletePhotos([ids[0]])!)).status).toBe(
      'completed',
    )
    expect(t.library.getPhotoStack(ids[4])?.coverId).toBe(ids[4])
    await finishTask(t.library, t.library.deletePhotos([ids[4]])!)
    expect(t.library.getPhotoStack(ids[3])?.coverId).toBe(ids[3])
    await finishTask(t.library, t.library.deletePhotos([ids[3]])!)
    expect(t.library.getPhotoStack(ids[1])?.coverId).toBe(ids[1])
    await finishTask(t.library, t.library.deletePhotos([ids[1]])!)
    expect(t.library.listStacks().stacks).toEqual([])
    expect(t.library.list().total).toBe(1)
    expect(() => t.library.getStackMembers(stack.id)).toThrow('unavailable')
  } finally {
    await t.close()
  }
})

test('a rejected removal retains stack membership and cancellation drains the current registration change', async () => {
  const t = await stackFixture(4)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  try {
    const ids = t.photos.map((p) => p.id)
    const stack = await t.library.groupPhotos(ids, ids[0], t.library.listStacks().revision)
    beforeFixtureRemoval(t.library.catalogCommands, async () => {
      throw new Error('Registration unavailable')
    })
    expect((await finishTask(t.library, t.library.deletePhotos([ids[0]])!)).status).toBe('failed')
    expect(t.library.getPhotoStack(ids[0])).toEqual(stack)
    await t.restart()
    let pending = false
    beforeFixtureRemoval(t.library.catalogCommands, async () => {
      pending = true
      await gate
    })
    const task = t.library.deletePhotos(ids)!
    await expect.poll(() => pending).toBe(true)
    const cancelled = t.library.cancelTask(task)
    expect(t.library.listTasks().find((t) => t.id === task)?.status).toBe('cancelling')
    release()
    await cancelled
    expect(t.library.getPhotoStack(ids[1])).toMatchObject({ count: 3, coverId: ids[1] })
    expect(t.library.list().total).toBe(3)
  } finally {
    release()
    await t.close()
  }
})

test('removed registration stays removed after restart while its external file and saved edits remain', async () => {
  const t = await stackFixture(3)
  try {
    const ids = t.photos.map((photo) => photo.id)
    await t.library.groupPhotos(ids, ids[0], t.library.listStacks().revision)
    await finishTask(t.library, t.library.deletePhotos([ids[0]])!)
    await t.restart()
    expect(t.library.list().photos.map((photo) => photo.id)).not.toContain(ids[0])
    expect(t.library.getPhotoStack(ids[1])).toMatchObject({ count: 2 })
    expect(await readFile(join(t.root, 'photos', t.photos[0].filename), 'utf8')).toBe('original-0')
    const settings = inspectPortableFolder(join(t.root, 'photos'), false, t.photos[0].filename)
    expect(settings?.photos).toHaveLength(1)
  } finally {
    await t.close()
  }
})

test('gallery chunk windows, hidden boundaries and individual selection remain distinct', async () => {
  const t = await stackFixture(5)
  try {
    await t.restart()
    const ids = t.photos.map((p) => p.id)
    const stack = await t.library.groupPhotos(
      ids.slice(0, 3),
      ids[2],
      t.library.listStacks().revision,
    )
    const gallery = t.library.listGallery(0, [ids[0], ids[4]])
    expect(gallery.hiddenSelectedIds).toEqual([ids[0]])
    expect(t.library.locateGalleryPhoto(ids[0])?.photo.id).toBe(ids[0])
    expect(t.library.locateGalleryPhoto(ids[0])?.index).toBe(2)
    expect(t.library.locateGalleryPhoto(ids[0], -1)?.photo.id).toBe(ids[3])
    expect(t.library.getGalleryRange(ids[0], ids[4]).map((p) => p.id)).toEqual([
      ids[4],
      ids[3],
      ids[2],
      ids[0],
      ids[1],
    ])
    await t.library.setStackExpanded(stack.id, true, stack.revision)
    expect(t.library.getGalleryRange(ids[0], ids[4]).map((p) => p.id)).toEqual([
      ids[4],
      ids[3],
      ids[2],
      ids[0],
      ids[1],
    ])
    expect(t.library.getBrowseRange({ search: '', grouping: 'date' }, ids[0], ids[4])).toHaveLength(
      5,
    )
  } finally {
    await t.close()
  }
})

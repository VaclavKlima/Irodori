import {
  COLLECTION_CHUNK_SIZE,
  isCollectionChanged,
  type CollectionAnchor,
} from '../../../shared/collections'
import type { IrodoriApi } from '../../../shared/contracts'
import type {
  GalleryChunk,
  GalleryEntry,
  GalleryRevision,
  GallerySummary,
} from '../../../shared/stacks'
import { CollectionController } from './controller'
import { galleryLayout } from './gallery-layout'
import { locateAnchor } from './layout'

export function galleryKey(revision: GalleryRevision) {
  return `${revision.folderId ?? ''}:${revision.catalogRevision}:${revision.revision}`
}

export interface GalleryViewport {
  folderId?: string
  anchor: CollectionAnchor | null
  top: number
  height: number
  scrollRevision: number
}

export interface PreparedGalleryWindow {
  controller: CollectionController<GalleryEntry>
  restore?: { scrollRevision: number; height: number; top: number }
}

export function emptyGalleryWindow(): PreparedGalleryWindow {
  return { controller: new CollectionController<GalleryEntry>() }
}

export function anchoredGalleryTop(
  layout: ReturnType<typeof galleryLayout>,
  index: number,
  inset: number,
  height: number,
) {
  // Older checkpoints can have an inset from the taller grouped tiles.
  return Math.max(
    0,
    Math.min(
      layout.top(index) + Math.max(0, Math.min(layout.rowHeight - 1, inset)),
      layout.height - height,
    ),
  )
}

/** Publish a new order together with its visible rows, never with indices from the old order. */
export async function prepareGalleryWindow(
  api: Pick<IrodoriApi, 'getGalleryChunk' | 'locateGalleryPhoto'>,
  summary: GallerySummary,
  activeChunk: GalleryChunk | null,
  viewport: GalleryViewport | null,
): Promise<PreparedGalleryWindow> {
  const next = emptyGalleryWindow()
  const records = new Map<number, GalleryEntry>()
  const offsets = new Set<number>()
  const include = (chunk: GalleryChunk) => {
    offsets.add(chunk.offset)
    chunk.entries.forEach((entry, i) => records.set(chunk.offset + i, entry))
  }
  if (activeChunk) include(activeChunk)
  if (viewport && viewport.folderId === summary.folderId && summary.total) {
    const layout = galleryLayout(summary.total, summary.groups, 0)
    let top = Math.max(0, Math.min(viewport.top, layout.height - viewport.height))
    try {
      if (viewport.anchor) {
        const index = await locateAnchor(
          viewport.anchor,
          async (id) => {
            for (const [index, entry] of records) if (entry.photo.id === id) return index
            const location = await api.locateGalleryPhoto(id, 0, summary)
            if (location) include(location)
            return location?.index ?? null
          },
          summary.total,
        )
        top = anchoredGalleryTop(layout, index, viewport.anchor.inset, viewport.height)
      }
      next.restore = { scrollRevision: viewport.scrollRevision, height: viewport.height, top }
      // Location replies already include an aligned chunk. Only read what's missing
      // from the relocated viewport (including overscan), not the full catalog.
      for (const index of layout.indices(top, viewport.height)) {
        const offset = Math.floor(index / COLLECTION_CHUNK_SIZE) * COLLECTION_CHUNK_SIZE
        if (!offsets.has(offset)) include(await api.getGalleryChunk(offset, summary))
      }
    } catch (error) {
      if (isCollectionChanged(error)) throw error
      // Missing chunks still use the collection controller's ordinary loading/error/Retry path.
    }
  }
  next.controller.configure(
    galleryKey(summary),
    summary.total,
    async (offset) => ({
      records: (await api.getGalleryChunk(offset, summary)).entries,
    }),
    records,
  )
  return next
}

export function preparedScrollTop(window: PreparedGalleryWindow, revision: number, height: number) {
  const restore = window.restore
  if (restore && restore.scrollRevision === revision && restore.height === height)
    return restore.top
}

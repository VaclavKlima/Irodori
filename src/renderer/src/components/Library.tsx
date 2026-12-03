import { FolderSelect } from './FolderSelect'
import { sourceStatusLabel } from './photo-source-status'
import { galleryLayout } from '../collections/gallery-layout'
import {
  anchoredGalleryTop,
  galleryKey,
  preparedScrollTop,
  type GalleryViewport,
  type PreparedGalleryWindow,
} from '../collections/gallery-window'
import { ChevronRight, ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GalleryEntry, GallerySummary, StackSummary } from '../../../shared/stacks'
import type { FolderLocation, Photo, PhotoReference } from '../../../shared/contracts'
import type { CollectionAnchor } from '../../../shared/collections'
import { isCollectionChanged } from '../../../shared/collections'
import type { SelectionModifiers } from '../hooks/useLibrary'
import { useCollectionSnapshot } from '../hooks/useCollection'
import { useCollectionThumbnails } from '../hooks/useCollectionThumbnails'
import { currentCollectionPolicy } from '../collections/controller'
import { captureAnchor, collectionWindow, locateAnchor, revealNearest } from '../collections/layout'
import { CollectionThumbnail } from './CollectionThumbnail'
import styles from './Photos.module.css'

// Match the vertical .scroll padding in Photos.module.css when revealing a row.
const PHOTOS_SCROLL_INSET = 4

interface LibraryProps {
  visible: boolean
  covered: boolean
  folderId?: string
  folders: FolderLocation[]
  onFolderChange: (id?: string) => void
  summary: GallerySummary | null
  galleryWindow: PreparedGalleryWindow
  onViewport: (view: GalleryViewport | null) => void
  hiddenActiveCover: PhotoReference | null
  selectedIds: Map<string, PhotoReference>
  activeId: string | null
  focusId: string | null
  onFocus: (id: string | null) => void
  initialAnchor: CollectionAnchor | null
  onAnchor: (anchor: CollectionAnchor | null) => void
  reveal: { id: string; request: number } | null
  onSelect: (photo: Photo, modifiers: SelectionModifiers) => void
  onToggle: (photo: Photo) => void
  onContextMenu: (photo: Photo, element: HTMLElement, x: number, y: number) => void
  onShowCurrent: () => void
  onRefresh: () => Promise<void>
  onExpand: (stack: StackSummary) => void
}

export function Library({
  visible,
  covered,
  folderId,
  folders,
  onFolderChange,
  summary,
  galleryWindow,
  onViewport,
  hiddenActiveCover,
  selectedIds,
  activeId,
  focusId,
  onFocus,
  initialAnchor,
  onAnchor,
  reveal,
  onContextMenu,
  onSelect,
  onToggle,
  onShowCurrent,
  onRefresh,
  onExpand,
}: LibraryProps) {
  const interactive = visible && !covered
  const viewport = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 216, height: 500 })
  const key = summary ? galleryKey(summary) : ''
  const [scroll, setScroll] = useState({ top: 0, revision: 0, key: '' })
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null)
  const [direction, setDirection] = useState<-1 | 1>(1)
  const [revealError, setRevealError] = useState('')
  const [revealRetry, setRevealRetry] = useState(0)
  const scrollRevision = useRef(0)
  const setScrollTop = useCallback(
    (top: number) => {
      const revision = scrollRevision.current
      setScroll((previous) =>
        top === previous.top && revision === previous.revision && key === previous.key
          ? previous
          : { top, revision, key },
      )
    },
    [key],
  )
  const navigation = useRef(0)
  const revealedRequest = useRef<number | null>(null)
  const controlFocus = useRef<{
    photoId: string | undefined
    groupId: string | undefined
    control: 'photo' | 'toggle'
    element: HTMLElement
  } | null>(null)
  const savedAnchor = useRef(initialAnchor)
  const restored = useRef(false)
  const restoredLayout = useRef<{ key: string; width: number; height: number } | null>(null)
  const restoring = useRef(false)
  const { controller, records, error, loading } = useCollectionSnapshot(
    galleryWindow.controller,
    (error) => {
      if (!isCollectionChanged(error)) return false
      void onRefresh()
      return true
    },
  )
  const scrollTop =
    (key !== scroll.key
      ? preparedScrollTop(galleryWindow, scroll.revision, size.height)
      : undefined) ?? scroll.top
  const rowHeight = 56
  const layout = useMemo(
    () => galleryLayout(summary?.total ?? 0, summary?.groups ?? [], Math.max(0, size.width - 14)),
    [summary?.total, summary?.groups, size.width],
  )
  const window = useMemo(
    () =>
      collectionWindow(
        layout,
        scrollTop,
        size.height,
        direction,
        interactive ? currentCollectionPolicy().lookahead : 0,
        interactive && focusedIndex !== null ? [focusedIndex] : [],
        visible,
      ),
    [layout, scrollTop, size.height, focusedIndex, interactive, visible, direction],
  )
  const latest = useRef({ scrollTop, summary, interactive, focusId })
  useLayoutEffect(() => {
    latest.current = { scrollTop, summary, interactive, focusId }
  })
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height > 0)
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!summary) return
    let live = true
    const ticket = scrollRevision.current
    const anchor = savedAnchor.current
    restoring.current = true
    const followTop = restored.current && latest.current.scrollTop <= 1 && !latest.current.focusId
    const previous = restoredLayout.current
    const newRevision = previous?.key !== key
    if (newRevision) navigation.current++
    const unchanged =
      !newRevision && previous.width === size.width && previous.height === size.height
    restoredLayout.current = { key, ...size }
    if (unchanged || (reveal && revealedRequest.current !== reveal.request)) {
      restoring.current = false
      restored.current = true
      return
    }
    if (newRevision && galleryWindow.restore) {
      // Apply the matching geometry and anchor before paint, unless the user scrolled since.
      const top = preparedScrollTop(galleryWindow, ticket, size.height)
      if (top !== undefined && viewport.current) {
        viewport.current.scrollTop = top
        latest.current.scrollTop = top
        setScrollTop(top)
      }
      restoring.current = false
      restored.current = true
      return
    }
    if (!anchor || followTop) {
      restoring.current = false
      restored.current = true
      return
    }
    const restore = async () => {
      const index = await locateAnchor(
        anchor,
        async (id) =>
          (await globalThis.window.irodori.locateGalleryPhoto(id, 0, summary))?.index ?? null,
        summary.total,
      )
      if (!live || ticket !== scrollRevision.current || !viewport.current) return
      const top = anchoredGalleryTop(layout, index, anchor.inset, size.height)
      restoring.current = true
      viewport.current.scrollTop = top
      latest.current.scrollTop = top
      setScrollTop(top)
      restoring.current = false
    }
    void restore()
      .catch((failure) => {
        if (isCollectionChanged(failure)) void onRefresh()
      })
      .finally(() => {
        if (live) restoring.current = false
      })
    restored.current = true
    return () => {
      live = false
    }
  }, [summary, key, galleryWindow, layout, size, onRefresh, reveal, setScrollTop])
  useEffect(() => {
    controller.setWindow(window)
  }, [controller, window])
  useCollectionThumbnails(records, window, (entry) => entry.photo.thumbnailUrl)
  useLayoutEffect(() => {
    if (!visible || !summary) {
      onViewport(null)
      return
    }
    // Keep the last measured viewport until restoration finishes. An overlay owns input,
    // not the rows that are still on screen when the next import publication arrives.
    if (restoring.current) return
    const top = viewport.current?.scrollTop ?? scrollTop
    const anchor = captureAnchor(
      layout,
      top,
      records,
      (entry) => entry.photo.id,
      (entry) => entry.cover?.id,
    )
    if (anchor) {
      savedAnchor.current = anchor
      onAnchor(anchor)
    }
    onViewport({
      folderId: summary.folderId,
      top,
      height: size.height,
      scrollRevision: scrollRevision.current,
      anchor: top <= 1 && !focusId ? null : anchor,
    })
  }, [
    visible,
    summary,
    records,
    scrollTop,
    scroll.revision,
    size.height,
    focusId,
    layout,
    onAnchor,
    onViewport,
  ])
  useLayoutEffect(() => () => onViewport(null), [onViewport])
  useLayoutEffect(() => {
    if (visible && viewport.current) viewport.current.scrollTop = latest.current.scrollTop
  }, [visible])
  useLayoutEffect(() => {
    const recovery = controlFocus.current
    if (!recovery || !viewport.current || !interactive || !records.size) return
    if (document.activeElement === recovery.element) return
    if (
      recovery.element.isConnected ||
      (document.activeElement !== document.body && document.activeElement !== viewport.current)
    ) {
      controlFocus.current = null
      return
    }
    const target =
      recovery.control === 'photo'
        ? viewport.current.querySelector<HTMLElement>(
            `[data-testid="photo-card-${recovery.photoId}"]`,
          )
        : viewport.current.querySelector<HTMLElement>(
            `[data-group-id="${recovery.groupId}"] [data-group-control="${recovery.control}"]`,
          )
    if (target) {
      target.focus({ preventScroll: true })
    }
  }, [records, interactive])

  useEffect(() => {
    if (!interactive || !summary || !focusId) return
    let live = true
    void globalThis.window.irodori.locateGalleryPhoto(focusId, 0, summary).then(
      (location) => {
        if (live) setFocusedIndex(location?.index ?? null)
      },
      (failure) => {
        if (isCollectionChanged(failure)) void onRefresh()
      },
    )
    return () => {
      live = false
    }
  }, [interactive, focusId, summary, onRefresh])
  useEffect(() => {
    if (!interactive || !reveal || !summary || revealedRequest.current === reveal.request) return
    const ticket = ++navigation.current
    let live = true
    const isCurrent = () => {
      const current = latest.current
      return (
        live &&
        ticket === navigation.current &&
        current.interactive &&
        current.summary?.catalogRevision === summary.catalogRevision &&
        current.summary.revision === summary.revision &&
        current.summary.folderId === summary.folderId
      )
    }
    setRevealError('')
    void globalThis.window.irodori
      .locateGalleryPhoto(reveal.id, 0, summary)
      .then(async (location) => {
        if (!location || !isCurrent() || !viewport.current) return
        const entry = await controller.get(location.index)
        if (!isCurrent() || !viewport.current) return
        if (!entry) throw new Error('This photograph is no longer available in the collection.')
        revealedRequest.current = reveal.request
        const top = revealNearest(
          viewport.current,
          layout.top(location.index) + PHOTOS_SCROLL_INSET,
          layout.box(location.index).height,
        )
        latest.current.scrollTop = top
        scrollRevision.current++
        setScrollTop(top)
      })
      .catch((failure: unknown) => {
        if (!isCurrent() || (failure instanceof Error && failure.name === 'AbortError')) return
        if (isCollectionChanged(failure)) void onRefresh()
        else setRevealError(String(failure))
      })
    return () => {
      live = false
    }
  }, [
    interactive,
    reveal,
    summary,
    controller,
    layout,
    rowHeight,
    onRefresh,
    revealRetry,
    setScrollTop,
  ])
  async function navigateIndex(index: number, modifiers: SelectionModifiers) {
    if (!summary?.total || !viewport.current) return
    const ticket = ++navigation.current
    index = Math.max(0, Math.min(summary.total - 1, index))
    try {
      const entry = await controller.get(index)
      if (!entry || ticket !== navigation.current || !latest.current.interactive) return
      setFocusedIndex(index)
      onFocus(entry.photo.id)
      if (!modifiers.toggle || modifiers.shift) onSelect(entry.photo, modifiers)
      const top = revealNearest(
        viewport.current,
        layout.top(index) + PHOTOS_SCROLL_INSET,
        layout.box(index).height,
      )
      scrollRevision.current++
      latest.current.scrollTop = top
      setScrollTop(top)
      viewport.current.focus({ preventScroll: true })
    } catch (failure) {
      if (isCollectionChanged(failure)) void onRefresh()
    }
  }
  const renderedGroups = new Map<
    string,
    { geometry: NonNullable<ReturnType<typeof layout.group>>; indices: number[] }
  >()
  for (const index of window.overscan) {
    const geometry = layout.group(index)
    if (!geometry) continue
    const entry = renderedGroups.get(geometry.stackId) ?? { geometry, indices: [] }
    entry.indices.push(index)
    renderedGroups.set(geometry.stackId, entry)
  }
  const groupMetadata = new Map<string, GalleryEntry>()
  for (const entry of records.values()) {
    if (entry.stack) groupMetadata.set(entry.stack.id, entry)
  }
  function renderPhoto(index: number, groupTop?: number) {
    const geometry = layout.box(index)
    const entry = records.get(index)
    const placement = {
      top: geometry.top - (groupTop ?? 0),
      left: geometry.left,
      width: geometry.width,
      height: geometry.height,
    }
    if (!entry)
      return (
        <div
          key={`loading-${index}`}
          className={styles.placeholder}
          style={placement}
          role="status"
          aria-label="Loading photo"
        />
      )
    const { photo, stack, memberIndex, mergeSourceCount } = entry
    const isCurrent = activeId === photo.id
    const isCover = !!stack && memberIndex === 0
    const status =
      sourceStatusLabel(photo.sourceStatus) ||
      (isCurrent
        ? 'Current'
        : stack
          ? isCover
            ? 'Group cover'
            : 'Group member'
          : photo.width && photo.height
            ? photo.width + ' × ' + photo.height
            : '')
    return (
      <div
        key={photo.id}
        className={`${styles.row} ${isCover ? styles.cover : ''}`}
        style={placement}
        data-stack-id={stack?.id}
        data-photo-id={photo.id}
      >
        <button
          id={`editor-photo-${photo.id}`}
          tabIndex={-1}
          className={styles.card}
          aria-label={`Select ${photo.filename}`}
          aria-selected={selectedIds.has(photo.id)}
          aria-pressed={selectedIds.has(photo.id)}
          aria-current={isCurrent ? 'true' : undefined}
          data-testid={`photo-card-${photo.id}`}
          data-focused={focusId === photo.id}
          title={
            mergeSourceCount === undefined
              ? photo.filename
              : `${photo.filename} · ${mergeSourceCount} recipe sources`
          }
          onClick={(event) => {
            navigation.current++
            setFocusedIndex(index)
            onFocus(photo.id)
            event.currentTarget.focus({ preventScroll: true })
            onSelect(photo, { shift: event.shiftKey, toggle: event.ctrlKey || event.metaKey })
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            setFocusedIndex(index)
            onFocus(photo.id)
            onContextMenu(photo, event.currentTarget, event.clientX, event.clientY)
          }}
        >
          <span className={styles.thumbnail}>
            <CollectionThumbnail url={photo.thumbnailUrl} />
            <span
              className={styles.selection}
              aria-hidden="true"
              hidden={!selectedIds.has(photo.id)}
            >
              ✓
            </span>
          </span>
          <span className={styles.caption}>{photo.filename}</span>
          <span className={styles.status} aria-hidden="true">
            {status}
          </span>
        </button>
        {isCover && (
          <button
            data-stack-toggle
            data-group-control="toggle"
            className={styles.groupToggle}
            aria-label={`${stack.expanded ? 'Collapse' : 'Expand'} stack for ${photo.filename}, ${stack.count} photos`}
            title={`${stack.expanded ? 'Collapse' : 'Expand'} group / ${stack.count} photos`}
            aria-expanded={stack.expanded}
            aria-controls={`group-members-${stack.id}`}
            onClick={() => onExpand(stack)}
          >
            <span>{stack.count}</span>
            {stack.expanded ? (
              <ChevronDown size={11} aria-hidden="true" />
            ) : (
              <ChevronRight size={11} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    )
  }
  return (
    <aside
      className={styles.library}
      aria-label="Photo library"
      data-testid="photo-library"
      tabIndex={-1}
    >
      <div className={styles.heading}>
        <h2>Photos</h2>
        {folders.length > 0 && (
          <FolderSelect folders={folders} selected={folderId} onChange={onFolderChange} />
        )}
        <span className={styles.badge} aria-label={`${summary?.storedTotal ?? 0} photographs`}>
          {summary?.storedTotal ?? 0}
        </span>
      </div>
      <div className={styles.summary}>
        {summary?.storedTotal ?? 0} photos / {summary?.groups.length ?? 0}{' '}
        {summary?.groups.length === 1 ? 'group' : 'groups'}
      </div>
      <div
        ref={viewport}
        className={styles.scroll}
        data-testid="editor-photo-scroll"
        tabIndex={0}
        role="listbox"
        aria-label="Editor photographs"
        aria-multiselectable="true"
        aria-busy={loading}
        aria-activedescendant={
          focusedIndex !== null &&
          window.overscan.includes(focusedIndex) &&
          records.get(focusedIndex)
            ? `editor-photo-${records.get(focusedIndex)!.photo.id}`
            : undefined
        }
        data-row-height={rowHeight}
        data-gallery-revision={key || undefined}
        data-columns={1}
        data-cache-photos={records.size}
        onFocusCapture={(event) => {
          const element = event.target as HTMLElement
          const photoId = element.closest<HTMLElement>('[data-photo-id]')?.dataset.photoId
          const groupId = element.closest<HTMLElement>('[data-group-id]')?.dataset.groupId
          controlFocus.current =
            photoId || groupId
              ? {
                  photoId,
                  groupId,
                  control: element.dataset.groupControl === 'toggle' ? 'toggle' : 'photo',
                  element,
                }
              : null
        }}
        onScroll={(event) => {
          const top = event.currentTarget.scrollTop
          if (!visible) return
          if (top !== latest.current.scrollTop) {
            setDirection(top < latest.current.scrollTop ? -1 : 1)
            if (!restoring.current) scrollRevision.current++
          }
          latest.current.scrollTop = top
          setScrollTop(top)
        }}
        onKeyDown={(event) => {
          if (event.altKey || (event.target as HTMLElement).closest('[data-group-control]')) return
          const index = focusedIndex ?? layout.first(scrollTop)
          if (event.key === ' ') {
            event.preventDefault()
            void controller.get(index).then((entry) => {
              if (entry) onToggle(entry.photo)
            })
          } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            const entry = records.get(index)
            if (!entry) return
            event.preventDefault()
            const box = event.currentTarget.getBoundingClientRect()
            onContextMenu(entry.photo, event.currentTarget, box.left + 15, box.top + 15)
          } else if (
            [
              'ArrowLeft',
              'ArrowRight',
              'ArrowUp',
              'ArrowDown',
              'Home',
              'End',
              'PageUp',
              'PageDown',
            ].includes(event.key)
          ) {
            event.preventDefault()
            void navigateIndex(layout.move(index, event.key, size.height), {
              shift: event.shiftKey,
              toggle: event.ctrlKey || event.metaKey,
            })
          }
        }}
      >
        {(error || revealError) && (
          <p role="alert" className={styles.error}>
            {error || revealError}{' '}
            <button
              onClick={() => {
                controller.retry()
                setRevealError('')
                setRevealRetry((retry) => retry + 1)
              }}
            >
              Retry photographs
            </button>
          </p>
        )}
        {!summary && (
          <p role="status" className={styles.empty}>
            Loading photographs…
          </p>
        )}
        {summary && summary.total > 0 && (
          <div className={styles.list} style={{ height: layout.height }}>
            {window.overscan.map((index) => {
              const group = layout.group(index)
              if (!group) return renderPhoto(index)
              const { geometry, indices } = renderedGroups.get(group.stackId)!
              if (indices[0] !== index) return null
              const metadata = groupMetadata.get(geometry.stackId)
              const stack = metadata?.stack
              const cover =
                metadata?.cover ?? (metadata?.memberIndex === 0 ? metadata.photo : undefined)
              const expanded = geometry.count > 1
              const origin =
                stack?.origin === 'merge'
                  ? 'Merged group'
                  : stack?.origin === 'capture'
                    ? 'Capture sequence'
                    : stack
                      ? 'Manual group'
                      : 'Reading group…'
              return (
                <section
                  key={geometry.stackId}
                  className={styles.group}
                  style={{ top: geometry.top, width: geometry.width, height: geometry.height }}
                  data-group-id={geometry.stackId}
                  data-expanded={expanded}
                  aria-label={
                    cover ? `${cover.filename}, ${origin.toLowerCase()}` : 'Loading photo group'
                  }
                >
                  <div id={`group-members-${geometry.stackId}`} className={styles.groupMembers}>
                    {indices.map((index) => renderPhoto(index, geometry.top))}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>
      <div className={styles.footer}>
        <span role="status" data-testid="selection-count">
          {selectedIds.size} selected
        </span>
        {!!summary?.hiddenSelectedIds.length && (
          <details className={styles.hiddenSelection}>
            <summary>{summary.hiddenSelectedIds.length} selected in collapsed stacks</summary>
            <ul>
              {summary.hiddenSelectedIds.map((id) => (
                <li key={id}>{selectedIds.get(id)?.filename}</li>
              ))}
            </ul>
          </details>
        )}
        {hiddenActiveCover && (
          <p className={styles.hiddenSelection} role="status">
            Viewing a member of {hiddenActiveCover.filename}
          </p>
        )}
        <button className={styles.showCurrent} disabled={!activeId} onClick={onShowCurrent}>
          Show current
        </button>
      </div>
    </aside>
  )
}

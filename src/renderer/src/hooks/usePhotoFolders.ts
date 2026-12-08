import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderLocation } from '../../../shared/contracts'

export type PhotoOpenMode = 'files' | 'folder' | 'recursive' | 'watch'

export function usePhotoFolders(active: boolean, onError: (message: string) => void) {
  const [folders, setFolders] = useState<FolderLocation[]>([])
  const [opening, setOpening] = useState(false)
  const busy = useRef(false)
  const checking = useRef(false)
  const [locating, setLocating] = useState<string | null>(null)
  const [savingWatch, setSavingWatch] = useState(false)
  const locatingRef = useRef(false)
  const accept = useCallback((next: FolderLocation[]) => {
    setFolders((current) =>
      current.length === next.length &&
      current.every((folder, index) => {
        const other = next[index]
        return (
          folder.id === other.id &&
          folder.name === other.name &&
          folder.availability === other.availability &&
          folder.watching === other.watching &&
          folder.path === other.path
        )
      })
        ? current
        : next,
    )
  }, [])
  const reload = useCallback(() => window.irodori.listPhotoFolders().then(accept), [accept])
  const refresh = useCallback(
    async (availabilityOnly = false) => {
      if (locatingRef.current || (checking.current && availabilityOnly)) return
      checking.current = true
      try {
        const next = await window.irodori.refreshPhotoFolders(availabilityOnly)
        if (next) accept(next)
      } catch (error) {
        onError(String(error))
      } finally {
        checking.current = false
      }
    },
    [accept, onError],
  )
  useEffect(() => {
    if (!active) return
    const poll = () => {
      if (!document.hidden) void refresh(true)
    }
    void window.irodori.listPhotoFolders().then(accept, (error) => onError(String(error)))
    const timer = window.setInterval(poll, 5000)
    window.addEventListener('focus', poll)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', poll)
    }
  }, [active, accept, refresh, onError])

  const open = async (mode: PhotoOpenMode) => {
    if (busy.current) return null
    busy.current = true
    setOpening(true)
    try {
      const opened = await window.irodori.openPhotoSources(
        mode === 'files' ? 'files' : 'folder',
        mode === 'recursive',
      )
      if (opened?.folderId && mode === 'watch')
        await window.irodori.setFolderWatching(opened.folderId, true)
      if (opened) await reload()
      return opened
    } catch (error) {
      onError(String(error))
    } finally {
      busy.current = false
      setOpening(false)
    }
  }
  const locate = async (folderId: string) => {
    if (locatingRef.current) return
    locatingRef.current = true
    setLocating(folderId)
    try {
      if (await window.irodori.locatePhotoFolder(folderId)) await reload()
    } catch (error) {
      onError(String(error))
    } finally {
      locatingRef.current = false
      setLocating(null)
    }
  }
  const setWatching = async (id: string, watching: boolean) => {
    setSavingWatch(true)
    try {
      await window.irodori.setFolderWatching(id, watching)
      await reload()
    } catch (error) {
      onError(String(error))
    } finally {
      setSavingWatch(false)
    }
  }
  return { folders, opening, open, locating, locate, refresh, reload, savingWatch, setWatching }
}

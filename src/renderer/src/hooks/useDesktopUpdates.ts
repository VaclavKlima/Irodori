import { useEffect, useState } from 'react'
import type { UpdateView } from '../../../shared/desktop-updates'
import type { PanelOwner } from '../components/StatusDisclosures'

export function useDesktopUpdates(hydrated: boolean, setPanel: PanelOwner['setPanel']) {
  const [updates, setUpdates] = useState<UpdateView | null>(null)
  useEffect(() => {
    if (!hydrated) return
    let active = true
    const apply = (view: UpdateView) => {
      if (!view.offer) {
        if (document.getElementById('update-control')?.contains(document.activeElement))
          document.getElementById('app-version')?.focus()
        setPanel((panel) => (panel === 'update' ? null : panel))
      }
      setUpdates(view)
    }
    const unsubscribe = window.irodori.onDesktopUpdates(apply)
    void window.irodori
      .startDesktopUpdates()
      .then(({ view, showNotes }) => {
        if (!active) return
        apply(view)
        if (showNotes) setPanel((panel) => panel ?? 'notes')
      })
      .catch(() => {
        // The version and platform remain available if the optional service fails.
        if (active) setUpdates(null)
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hydrated, setPanel])
  return updates
}

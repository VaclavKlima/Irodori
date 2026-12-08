import { ChevronDown, FolderOpen, FolderSync, Images } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import type { PhotoOpenMode } from '../hooks/usePhotoFolders'
import { CommandMenu } from './ui/CommandMenu'
import styles from '../App.module.css'

export function OpenPhotoActions({
  busy,
  onOpen,
}: {
  busy: boolean
  onOpen: (mode: PhotoOpenMode) => void
}) {
  const toggle = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const close = useCallback((restore = true) => {
    setPosition(null)
    if (restore) toggle.current?.focus()
  }, [])
  const show = () => {
    const box = toggle.current?.getBoundingClientRect()
    if (box) setPosition({ x: box.left, y: box.bottom })
  }
  return (
    <div className={styles.openPhotoActions}>
      <button className={styles.headerButton} disabled={busy} onClick={() => onOpen('folder')}>
        <FolderOpen size={14} /> {busy ? 'Opening…' : 'Open Folder'}
      </button>
      <button
        className={styles.headerButton}
        ref={toggle}
        disabled={busy}
        aria-label="More open options"
        aria-haspopup="menu"
        aria-expanded={!!position}
        onClick={() => (position ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            show()
          }
        }}
      >
        <ChevronDown size={12} />
      </button>
      {position && (
        <CommandMenu<PhotoOpenMode>
          id="open-photo-menu"
          label="Open photographs"
          {...position}
          sections={[
            {
              id: 'open',
              actions: [
                { id: 'files', label: 'Open Files…', icon: Images },
                { id: 'recursive', label: 'Open Folder with Subfolders…', icon: FolderOpen },
                { id: 'watch', label: 'Open and Watch Folder…', icon: FolderSync },
              ],
            },
          ]}
          onAction={(action) => {
            close()
            onOpen(action)
          }}
          onClose={close}
        />
      )}
    </div>
  )
}

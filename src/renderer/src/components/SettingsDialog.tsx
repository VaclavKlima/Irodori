import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { ChartColumn, Cpu, Folders, Monitor, X } from 'lucide-react'
import littleJizo from '../../../../assets/app/icons/generated/icon-64.png'
import { Button, IconButton } from './ui/Controls'
import { FolderSettings, type FolderSettingsProps } from './FolderSettings'
import { PreviewMemory } from './PreviewMemory'
import { SettingsConfirmation } from './SettingsConfirmation'
import styles from './SettingsDialog.module.css'

type Props = FolderSettingsProps &
  Pick<ComponentProps<typeof PreviewMemory>, 'load' | 'save' | 'onClose'>
type Section = 'folders' | 'statistics' | 'memory'

export function SettingsDialog({ load, save, onClose, ...library }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<Section>('folders')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [destination, setDestination] = useState<Section | 'close' | null>(null)

  useLayoutEffect(() => {
    const element = dialog.current!
    const previous = document.activeElement
    element.showModal()
    element.querySelector<HTMLButtonElement>('nav [aria-current]')?.focus()
    return () => {
      element.close()
      // Discard can unmount both dialogs in one commit. Wait until the inner modal
      // releases the top layer before restoring the original toolbar button.
      queueMicrotask(() => {
        if (!element.open && previous instanceof HTMLElement && previous.isConnected)
          previous.focus({ preventScroll: true })
      })
    }
  }, [])

  function navigate(next: Section | 'close') {
    if (busy || next === section) return
    if (dirty) setDestination(next)
    else if (next === 'close') onClose()
    else setSection(next)
  }

  function link(id: Section, name: string, icon: typeof Folders) {
    return (
      <Button
        variant="quiet"
        leadingIcon={icon}
        aria-current={section === id ? 'page' : undefined}
        disabled={busy}
        onClick={() => navigate(id)}
      >
        {name}
      </Button>
    )
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Settings"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        navigate('close')
      }}
    >
      <header className={styles.header}>
        <img src={littleJizo} width={28} height={28} alt="" />
        <h1>Settings</h1>
        <IconButton
          icon={X}
          label="Close Settings"
          disabled={busy}
          onClick={() => navigate('close')}
        />
      </header>
      <nav className={styles.rail} aria-label="Settings sections">
        <h2>Library</h2>
        {link('folders', 'Folders', Folders)}
        {link('statistics', 'Statistics', ChartColumn)}
        <h2>Performance</h2>
        {link('memory', 'Preview memory', Cpu)}
        <span>
          <Monitor size={15} />
          This device
        </span>
      </nav>
      <div className={styles.content}>
        {section === 'memory' ? (
          <PreviewMemory
            load={load}
            save={save}
            onClose={onClose}
            onDirtyChange={setDirty}
            onSaving={setBusy}
          />
        ) : (
          <FolderSettings
            {...library}
            section={section}
            onFolders={() => setSection('folders')}
            busy={busy}
            onBusy={setBusy}
          />
        )}
      </div>
      {destination && (
        <SettingsConfirmation
          title="Discard memory changes?"
          action="Discard changes"
          onCancel={() => setDestination(null)}
          onConfirm={() => {
            setDirty(false)
            setDestination(null)
            if (destination === 'close') onClose()
            else setSection(destination)
          }}
        >
          <p>Your new preview budgets haven’t been applied. Cancel to continue editing them.</p>
        </SettingsConfirmation>
      )}
    </dialog>
  )
}

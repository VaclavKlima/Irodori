import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from './ui/Controls'
import styles from './SettingsDialog.module.css'

export function SettingsConfirmation({
  title,
  action,
  children,
  onCancel,
  onConfirm,
}: {
  title: string
  action: string
  children: ReactNode
  onCancel: () => void
  onConfirm: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = ref.current!
    element.showModal()
    element.querySelector('button')?.focus()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={styles.confirm}
      aria-labelledby={id}
      aria-describedby={`${id}-body`}
      onCancel={(event) => {
        event.stopPropagation()
        event.preventDefault()
        onCancel()
      }}
    >
      <h2 id={id}>{title}</h2>
      <div id={`${id}-body`}>{children}</div>
      <footer>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm}>
          {action}
        </Button>
      </footer>
    </dialog>
  )
}

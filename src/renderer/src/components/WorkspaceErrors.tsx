import { TriangleAlert, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Button, IconButton } from './ui/Controls'
import styles from './WorkspaceErrors.module.css'

interface WorkspaceError {
  label: string
  message: string
  dismiss: () => void
}

function ErrorRow({ label, message, dismiss }: WorkspaceError) {
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()
  // Lead with the reason, not Electron's transport prefix. Details keep the original message.
  const reason = message
    .replace(/^Error: /, '')
    .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    .trim()
    .split('\n', 1)[0]
  return (
    <div role="group" aria-label={label} className={styles.row}>
      <TriangleAlert className={styles.icon} size={16} aria-hidden="true" />
      <p role="alert" className={styles.summary}>
        <strong>{label}:</strong> {reason || message}
      </p>
      <Button
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded(!expanded)}
      >
        Details
      </Button>
      <IconButton icon={X} label="Dismiss error" onClick={dismiss} />
      <div
        id={detailsId}
        className={styles.details}
        hidden={!expanded}
        data-selectable-text
        tabIndex={0}
        role="region"
        aria-label={`${label} error details`}
      >
        {message}
      </div>
    </div>
  )
}

export function WorkspaceErrors({
  errors,
  returnFocus,
}: {
  errors: WorkspaceError[]
  returnFocus: () => void
}) {
  const visible = errors.filter((error) => error.message)
  if (!visible.length) return null
  return (
    <section className={styles.banner} aria-label="Workspace errors">
      {visible.map((error) => (
        <ErrorRow
          key={error.label}
          {...error}
          dismiss={() => {
            error.dismiss()
            returnFocus()
          }}
        />
      ))}
    </section>
  )
}

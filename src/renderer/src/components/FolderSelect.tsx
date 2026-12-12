import { useMemo } from 'react'
import type { FolderLocation } from '../../../shared/contracts'
import { folderLabel, sourceStatusLabel } from './photo-source-status'

export function FolderSelect({
  folders,
  selected,
  onChange,
}: {
  folders: FolderLocation[]
  selected?: string
  onChange: (id?: string) => void
}) {
  const names = useMemo(() => {
    const counts = new Map<string, number>()
    for (const folder of folders) {
      const label = folderLabel(folder)
      counts.set(label, 1 + (counts.get(label) ?? 0))
    }
    return counts
  }, [folders])
  return (
    <select
      aria-label="Photo folder"
      data-focus-key="folder"
      value={selected ?? ''}
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      <option value="">All Photos</option>
      {folders.map((folder) => (
        <option key={folder.id} value={folder.id} title={folder.path}>
          {folderLabel(folder, names.get(folderLabel(folder)) !== 1)}
          {folder.availability === 'online' ? '' : ` · ${sourceStatusLabel(folder.availability)}`}
        </option>
      ))}
    </select>
  )
}

import type { FolderLocation, Photo } from '../../../shared/contracts'

export function folderLabel(folder: FolderLocation, includePath = false) {
  const name = includePath ? folder.path : folder.name
  return folder.previous ? `${name} (previous folder)` : name
}

export function sourceStatusLabel(status: Photo['sourceStatus']): string {
  switch (status) {
    case 'read-only':
      return 'Read-only'
    case 'offline':
      return 'Offline'
    case 'changed':
      return 'Original changed'
    default:
      return ''
  }
}

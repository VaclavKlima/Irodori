import type { Photo } from '../../../shared/contracts'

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

/** A disposable, display-only half-float canvas. Never a source for processing or analysis. */
export interface EditedViewRef {
  photoId: string
  key: string
  width: number
  height: number
}

export const MAX_EDITED_VIEW_BYTES = 48 * 1024 ** 2
export function editedViewBytes(ref: EditedViewRef) {
  const hash = /^[a-f0-9]{64}$/
  if (
    !ref ||
    typeof ref.photoId !== 'string' ||
    !hash.test(ref.photoId) ||
    typeof ref.key !== 'string' ||
    !hash.test(ref.key) ||
    ![ref.width, ref.height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 16384) ||
    ref.width * ref.height * 8 > MAX_EDITED_VIEW_BYTES
  )
    throw new Error('Invalid edited preview identity or extent.')
  return ref.width * ref.height * 8
}

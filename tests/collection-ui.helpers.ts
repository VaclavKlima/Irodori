import type { Locator, Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { galleryLayout } from '../src/renderer/src/collections/gallery-layout'
import { galleryKey } from '../src/renderer/src/collections/gallery-window'

export async function scrollCollection(viewport: Locator, index: number) {
  await viewport.evaluate((element, index) => {
    const rowHeight = Number((element as HTMLElement).dataset.rowHeight),
      columns = Number((element as HTMLElement).dataset.columns ?? 1)
    element.scrollTop = Math.floor(index / columns) * rowHeight
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  }, index)
}
export async function revealEditorPhoto(page: Page, id: string) {
  const folderId = await page
    .getByTestId('photo-library')
    .getByRole('combobox', { name: 'Photo folder' })
    .inputValue()
  const location = await page.evaluate(
    ({ id, folderId }) =>
      window.irodori.locateGalleryPhoto(id, 0, undefined, folderId || undefined),
    { id, folderId },
  )
  expect(location).not.toBeNull()
  const viewport = page.getByTestId('editor-photo-scroll')
  await expect(viewport).toHaveAttribute('data-gallery-revision', galleryKey(location!))
  const width = await viewport.evaluate((element) => element.clientWidth - 14)
  const top = galleryLayout(location!.total, location!.groups, width).top(location!.index)
  await viewport.evaluate((element, top) => {
    element.scrollTop = top
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  }, top)
  await expect(page.getByTestId(`photo-card-${id}`)).toBeVisible()
  return page.getByTestId(`photo-card-${id}`)
}
export async function revealImportCandidate(page: Page, index: number, filename?: string) {
  await scrollCollection(page.getByTestId('import-scroll'), index)
  if (filename)
    await expect(
      page.getByRole('checkbox', { name: `Import ${filename}`, exact: true }),
    ).toBeVisible()
}

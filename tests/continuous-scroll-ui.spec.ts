import { test, expect } from './electron.fixture'
import { seedLargeBrowser } from './all-photos.helpers'
import { revealEditorPhoto, scrollCollection } from './collection-ui.helpers'
import { mockImportReview } from './import-review-ui.helpers'
import { choose, importPhotos, stepImportCopies } from './import.helpers'

test('Editor keeps visible photographs mounted through selection and import publication', async ({
  irodori: { app, page },
}) => {
  await importPhotos(app, page, undefined, false)
  const scroll = page.getByTestId('editor-photo-scroll')
  const thumbnails = scroll.locator('[data-photo-id] img')
  await expect(thumbnails).toHaveCount(2)
  const originalImages = await thumbnails.elementHandles()
  for (const filename of ['mountain-ridge.jpg', 'alpine-lake.jpg', 'mountain-ridge.jpg']) {
    await scroll.getByRole('button', { name: `Select ${filename}`, exact: true }).click()
    await expect(page.getByTestId('preview-filename')).toHaveText(filename)
  }
  const stillMounted = () =>
    Promise.all(originalImages.map((image) => image.evaluate((img) => img.isConnected)))
  expect(await stillMounted()).toEqual([true, true])

  await importPhotos(app, page, ['tests/fixtures/photos/forest-light.jpg'], false)
  await expect(thumbnails).toHaveCount(3)
  await expect(page.getByTestId('preview-filename')).toHaveText('mountain-ridge.jpg')
  await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
  expect(await stillMounted()).toEqual([true, true])
})

test('clicking between Editor photos does not restart a still-visible thumbnail decode', async ({
  irodori: { app, page },
}) => {
  const held = await page.evaluateHandle(() => {
    const images: HTMLImageElement[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const decode = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = async function () {
      if (this.src.startsWith('irodori-photo://library/') && this.src.endsWith('/thumb')) {
        images.push(this)
        await gate
      }
      return decode.call(this)
    }
    return {
      images,
      finish: () => {
        HTMLImageElement.prototype.decode = decode
        release()
      },
    }
  })
  try {
    await importPhotos(app, page, undefined, false)
    const [first, second] = (await page.evaluate(() => window.irodori.listPhotos())).photos
    await expect
      .poll(() =>
        held.evaluate((s, url) => s.images.some((img) => img.src === url), first.thumbnailUrl),
      )
      .toBe(true)
    const decoding = await held.evaluateHandle(
      (s, url) => s.images.find((img) => img.src === url)!,
      first.thumbnailUrl,
    )
    for (const photo of [first, second]) {
      await page.getByTestId(`photo-card-${photo.id}`).click()
      await expect(page.getByTestId('preview-filename')).toHaveText(photo.filename)
      expect(await decoding.evaluate((img) => img.getAttribute('src'))).toBe(first.thumbnailUrl)
    }
  } finally {
    await held.evaluate((s) => s.finish())
  }
  await expect(page.getByTestId('editor-photo-scroll').locator('[data-photo-id] img')).toHaveCount(
    2,
  )
})

test('every import publication keeps the visible Photos rows painted with Background tasks closed or open', async ({
  irodori: { app, page },
}) => {
  await seedLargeBrowser(app, page, 75)
  const [active, anchor] = await page.evaluate(async () => {
    const { photos } = await window.irodori.listPhotos()
    return [photos[0], photos[57]]
  })
  await (await revealEditorPhoto(page, active.id)).click()
  const row = await revealEditorPhoto(page, anchor.id)
  const paths = [
    'alpine-lake',
    'forest-light',
    'mountain-ridge',
    'quiet-valley',
    'coastal-dunes',
  ].map((name) => `tests/fixtures/photos/${name}.jpg`)
  await page.getByRole('button', { name: 'Import photos', exact: true }).click()
  await choose(app, page, paths)
  await expect(page.getByTestId('import-status')).toContainText('Ready to import')
  const copies = await stepImportCopies(app, paths)
  try {
    await page.getByRole('button', { name: 'Import 5 photos', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const scroll = page.getByTestId('editor-photo-scroll')
    await expect(scroll.getByRole('status', { name: /Loading (photo|thumbnail)/ })).toHaveCount(0)
    const clip = (await row.locator('img').boundingBox())!
    const before = await page.screenshot({ clip })
    const watch = await scroll.evaluateHandle((el) => {
      const bounds = el.getBoundingClientRect()
      const visible = Array.from(el.querySelectorAll('[data-photo-id] img'))
        .filter((img) => {
          const box = img.getBoundingClientRect()
          return box.bottom > bounds.top && box.top < bounds.bottom
        })
        .map((img) => ({
          img,
          top: img.getBoundingClientRect().top,
          label: img.closest('button')?.ariaLabel,
        }))
      let fault = ''
      const inspect = () => {
        if (fault) return
        for (const { img, top, label } of visible) {
          const current = img.getBoundingClientRect().top
          if (!img.isConnected || Math.abs(current - top) > 1) {
            fault = `${label}: ${img.isConnected ? `moved from ${top} to ${current}` : 'detached'} at ${el.dataset.galleryRevision}, scroll ${el.scrollTop}, ${el.querySelectorAll('[aria-label="Loading photo"]').length} placeholders`
            return
          }
        }
      }
      const observer = new MutationObserver(inspect)
      observer.observe(el, { subtree: true, childList: true, attributes: true })
      return {
        count: visible.length,
        fault: () => {
          inspect()
          return fault
        },
        stop: () => observer.disconnect(),
      }
    })
    try {
      expect(await watch.evaluate((s) => s.count)).toBeGreaterThan(2)
      for (let added = 1; added <= paths.length; added++) {
        if (added === 3) {
          const progress = page.getByTestId('task-progress')
          const overflow = await progress.evaluate(
            (el) =>
              el.getBoundingClientRect().bottom -
              el.closest('footer')!.getBoundingClientRect().bottom,
          )
          expect(
            overflow,
            'Focusing task progress must not scroll the workspace',
          ).toBeLessThanOrEqual(0)
          await progress.click()
        }
        if (added === 5) await page.getByRole('button', { name: 'Close task details' }).click()
        await expect.poll(() => copies.evaluate((s) => s.waiting())).toBeGreaterThan(0)
        await copies.evaluate((s) => s.next())
        await expect(page.getByLabel(`${75 + added} photographs`, { exact: true })).toBeVisible()
        expect(await watch.evaluate((s) => s.fault())).toBe('')
        expect(
          (await page.screenshot({ clip })).equals(before),
          `Thumbnail pixels after addition ${added}`,
        ).toBe(true)
        if (added === 3 || added === 4) {
          await expect(page.getByTestId('task-details')).toContainText(
            `${added} / 5 photos imported`,
          )
          await expect(page.getByRole('button', { name: 'Close task details' })).toBeFocused()
        }
      }
      await expect(page.getByTestId('preview-filename')).toHaveText(active.filename)
      await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
    } finally {
      await watch.evaluate((s) => s.stop())
    }
  } finally {
    await copies.evaluate((s) => s.restore())
  }
})

test('Editor scrolls across unloaded rows, keeps selection and preview, and keyboard focus stays independent', async ({
  irodori,
}) => {
  await seedLargeBrowser(irodori.app, irodori.page, 185)
  const { page } = await irodori.restart()
  const scroll = page.getByTestId('editor-photo-scroll')
  const summary = await page.evaluate(() => window.irodori.getGallerySummary())
  const first = (
    await page.evaluate((revision) => window.irodori.getGalleryChunk(0, revision), summary)
  ).entries[0].photo
  const last = (
    await page.evaluate((revision) => window.irodori.getGalleryChunk(180, revision), summary)
  ).entries.at(-1)!.photo
  await revealEditorPhoto(page, first.id)
  await page.getByTestId(`photo-card-${first.id}`).click()
  const original = await page.getByTestId('preview-filename').textContent()
  await revealEditorPhoto(page, last.id)
  await expect(page.getByTestId('preview-filename')).toHaveText(original!)
  await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
  await scroll.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await expect(page.getByTestId(`photo-card-${last.id}`)).toHaveAttribute('data-focused', 'true')
  await expect(page.getByTestId('preview-filename')).toHaveText(original!)
  await page.keyboard.press('Space')
  await expect(page.getByTestId('selection-count')).toHaveText('2 selected')
  await expect(page.getByTestId('preview-filename')).toHaveText(original!)
  await page.keyboard.press('Home')
  await expect(page.getByTestId('preview-filename')).toHaveText(first.filename)
  await page.keyboard.press('Shift+End')
  await expect(page.getByTestId('selection-count')).toHaveText('185 selected')
  await expect(page.getByTestId('preview-filename')).toHaveText(last.filename)
  const policy = await page.evaluate(() => window.irodori.getCollectionPolicy())
  expect(Number(await scroll.getAttribute('data-cache-photos'))).toBeLessThanOrEqual(policy.records)
  await expect(page.getByRole('navigation', { name: /pages/ })).toHaveCount(0)
})
test('import review has a full native scrollbar and preserves ID choices and an inset through discovery prepends', async ({
  irodori,
}) => {
  const { app, page } = irodori,
    control = await mockImportReview(app, 185)
  try {
    await page.getByRole('button', { name: 'Import photos', exact: true }).click()
    await page.getByRole('button', { name: 'Choose photos', exact: true }).click()
    await expect(page.getByTestId('import-status')).toContainText('185 found')
    const scroll = page.getByTestId('import-scroll')
    await scrollCollection(scroll, 100)
    const chosen = page.getByRole('checkbox', { name: 'Import 100.jpg', exact: true })
    await chosen.focus()
    await chosen.press('Space')
    await expect(chosen).not.toBeChecked()
    const anchor = await scroll.evaluate((el) => {
      const bounds = el.getBoundingClientRect()
      const first = Array.from(el.querySelectorAll<HTMLElement>('[data-candidate-id]')).find(
        (row) => row.getBoundingClientRect().bottom > bounds.top,
      )
      return {
        id: first?.dataset.candidateId,
        inset: first ? first.getBoundingClientRect().top - bounds.top : 0,
        top: el.scrollTop,
      }
    })
    await control.evaluate((s) => s.prepend(3))
    await expect(page.getByTestId('import-status')).toContainText('188 found')
    await expect(chosen).not.toBeChecked()
    await expect(chosen).toBeFocused()
    expect(
      await scroll.evaluate((el, id) => {
        const row = el.querySelector<HTMLElement>(`[data-candidate-id="${id}"]`)
        return row ? row.getBoundingClientRect().top - el.getBoundingClientRect().top : null
      }, anchor.id),
    ).toBeCloseTo(anchor.inset, 0)
    await scroll.focus()
    await page.keyboard.press('End')
    await expect(page.getByRole('checkbox', { name: 'Import 184.jpg', exact: true })).toBeFocused()
    await expect(page.getByRole('navigation', { name: /pages/ })).toHaveCount(0)
    await control.evaluate((s) => {
      s.finish()
      s.releaseThumbnails()
    })
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  } finally {
    await control.evaluate((s) => s.releaseAll())
  }
})
test('more than 60 fully readable task errors scroll independently and retain position when reopened', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const task = {
      id: 'errors-fixture',
      kind: 'import',
      title: 'Import finished with errors',
      status: 'failed',
      errorCount: 125,
    }
    ipcMain.removeHandler('tasks:list')
    ipcMain.handle('tasks:list', () => [task])
    ipcMain.removeHandler('tasks:errors')
    ipcMain.handle('tasks:errors', (_event, _id: string, offset: number) => ({
      total: 125,
      errors: Array.from({ length: Math.min(60, 125 - offset) }, (_, i) => ({
        filename: `error-${offset + i}.jpg`,
        message:
          `Full message ${offset + i}: ` +
          'A readable failure description. '.repeat(((offset + i) % 5) + 1),
      })),
    }))
    BrowserWindow.getAllWindows().forEach((w) =>
      w.webContents.send('library:event', { tasksChanged: true }),
    )
  })
  await page.getByTestId('task-progress').click()
  await page.getByRole('button', { name: 'Show 125 errors', exact: true }).click()
  const errors = page.getByTestId('task-errors-errors-fixture')
  await expect(errors).toContainText('error-0.jpg')
  await errors.focus()
  await page.keyboard.press('End')
  await expect(errors).toContainText('error-124.jpg')
  expect(await errors.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(240)
  await errors.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  const top = await errors.evaluate((el) => el.scrollTop)
  await page.getByRole('button', { name: 'Close task details', exact: true }).click()
  await page.getByTestId('task-progress').click()
  await expect(errors).toBeVisible()
  expect(await errors.evaluate((el) => el.scrollTop)).toBeCloseTo(top, 0)
  await page.getByRole('button', { name: 'Hide 125 errors', exact: true }).click()
  await page.getByRole('button', { name: 'Show 125 errors', exact: true }).click()
  expect(await errors.evaluate((el) => el.scrollTop)).toBeCloseTo(top, 0)
})

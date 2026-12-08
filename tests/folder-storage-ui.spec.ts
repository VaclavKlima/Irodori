import { activateButton } from './button.helpers'
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Locator } from '@playwright/test'
import { expect, test } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { PORTABLE_SETTINGS_FILE } from '../src/main/portable-folder'

async function pick(app: ElectronApplication, paths: string[]) {
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: filePaths.length === 0, filePaths })
  }, paths)
}

async function expectCenteredIcon(button: Locator) {
  const offset = await button.evaluate(async (element) => {
    await document.fonts.ready
    const icon = element.querySelector('svg')!
    const label = document.createRange()
    label.selectNodeContents(element)
    label.setStartAfter(icon)
    const centerY = (rect: DOMRect) => rect.y + rect.height / 2
    return Math.abs(centerY(icon.getBoundingClientRect()) - centerY(label.getBoundingClientRect()))
  })
  expect(offset).toBeLessThanOrEqual(2)
}

test('watches a screenshot folder silently, keeps the active selection and discovers missed files on launch', async ({
  irodori,
}, info) => {
  const { app, page } = irodori
  const folder = info.outputPath('Game Screenshots')
  const png = 'assets/tests/images/raster/wikimedia/pelargonium/masks/pot.png'
  await mkdir(folder)
  await copyFile('tests/fixtures/photos/alpine-lake.jpg', join(folder, 'original.jpg'))
  await setEditorContentSize(app, page, 1100, 700)
  await pick(app, [folder])
  await activateButton(page.getByRole('button', { name: 'More open options' }))
  await activateButton(page.getByRole('menuitem', { name: 'Open and Watch Folder…' }))
  const original = page.getByRole('button', { name: 'Select original.jpg' })
  await activateButton(original)
  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  const watch = page.getByRole('checkbox', { name: 'Watch for new photos' })
  await expect(watch).toBeChecked()
  await watch.press('Space')
  await expect(watch).not.toBeChecked()
  await copyFile(png, join(folder, 'first.png'))
  await copyFile(png, join(folder, 'second.png'))
  await watch.press('Space')
  await expect(watch).toBeChecked()
  await expect(page.getByTestId('task-progress')).toContainText(
    'Added 2 photos from Game Screenshots',
  )
  await expect(page.getByTestId('browse-selection-count')).toContainText('3 matching · 1 selected')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
  await expect(original).toHaveAttribute('aria-current', 'true')
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await page.evaluate(async () => {
    const removed = (await window.irodori.listPhotos()).photos.find(
      (photo) => photo.filename === 'first.png',
    )!
    await window.irodori.deletePhotos([removed.id])
  })
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
    .toBe(2)
  await copyFile(png, join(folder, 'missed.png'))
  const restarted = (await irodori.restart()).page
  await expect
    .poll(() =>
      restarted.evaluate(async () =>
        (await window.irodori.listPhotos()).photos.map((p) => p.filename).sort(),
      ),
    )
    .toEqual(['missed.png', 'original.jpg', 'second.png'])
  await expect(restarted.getByTestId('task-progress')).toContainText(
    'Added 1 photo from Game Screenshots',
  )
  await expect(restarted.getByRole('button', { name: 'Select original.jpg' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  expect(await readFile(join(folder, 'first.png'))).toEqual(await readFile(png))
})

test('opens in place, scopes both workspaces, reconnects a folder and removes only its membership', async ({
  irodori,
}, info) => {
  test.setTimeout(90_000)
  const { app, page } = irodori
  const first = info.outputPath('First')
  const drive = info.outputPath('External')
  const reconnected = info.outputPath('Remounted')
  await mkdir(join(first, 'nested'), { recursive: true })
  await mkdir(drive)
  const name = 'photo.jpg'
  const a = 'tests/fixtures/photos/alpine-lake.jpg'
  const b = 'tests/fixtures/photos/mountain-ridge.jpg'
  await copyFile(a, join(first, name))
  await copyFile(b, join(drive, name))
  await copyFile(b, join(first, 'nested', 'nested.jpg'))
  await setEditorContentSize(app, page, 1100, 700)
  await activateButton(page.getByTestId('console-toggle'))
  await expect(page.getByTestId('console-panel')).toBeVisible()
  const editor = page.getByTestId('photo-library')
  await expect(editor.getByText('Loading photographs…')).toHaveCount(0)
  await expect(editor.getByRole('button', { name: /open folder|import/i })).toHaveCount(0)
  await pick(app, [first])
  await activateButton(
    page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }),
  )
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
    .toBe(1)
  await pick(app, [join(drive, name)])
  await activateButton(page.getByRole('button', { name: 'More open options' }))
  await activateButton(page.getByRole('menuitem', { name: 'Open Files…' }))
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
    .toBe(2)

  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  const browser = page.getByTestId('all-photos')
  await expect(browser.getByRole('option', { name: 'External', exact: true })).toHaveCount(1)
  const folderId = await page.evaluate(
    async () =>
      (await window.irodori.listPhotoFolders()).find((folder) => folder.name === 'External')!.id,
  )
  await expect(browser.getByRole('combobox', { name: 'Photo folder' })).toHaveValue(folderId)
  const grouped = await page.evaluate(async (folderId) => {
    const photos = (await window.irodori.listPhotos()).photos
    const others = photos.filter((photo) => photo.folderId !== folderId)
    const group = await window.irodori.groupPhotos(
      photos.map((photo) => photo.id),
      others[0].id,
      (await window.irodori.listStacks()).revision,
    )
    return group.id
  }, folderId)
  await browser.getByRole('combobox', { name: 'Photo folder' }).selectOption('')
  await expect(page.getByTestId('browse-selection-count')).toContainText('2 matching')
  await browser.getByRole('combobox', { name: 'Photo folder' }).selectOption(folderId)
  await expect(page.getByTestId('browse-selection-count')).toContainText('1 matching')
  await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
  await expect(editor.getByRole('combobox', { name: 'Photo folder' })).toHaveValue(folderId)
  expect(
    await page.evaluate(async (id) => (await window.irodori.getStackMembers(id)).total, grouped),
  ).toBe(2)
  await expect(editor.getByRole('button', { name: 'Select photo.jpg' })).toHaveCount(1)

  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  await rename(drive, reconnected)
  await activateButton(browser.getByRole('button', { name: 'Refresh folders' }))
  await expect(browser.getByRole('option', { name: 'External · Offline' })).toHaveCount(1)
  await expect(browser.getByText('Offline', { exact: true })).toBeVisible()
  await pick(app, [reconnected])
  await activateButton(browser.getByRole('button', { name: 'Locate Folder…' }))
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await window.irodori.listPhotoFolders()).find((folder) => folder.name === 'Remounted')
            ?.availability,
      ),
    )
    .toBe('online')
  await expect(browser.getByRole('button', { name: /Locat/ })).toHaveCount(0)
  await expect(browser.getByText('Offline', { exact: true })).toHaveCount(0)
  const settings = join(reconnected, PORTABLE_SETTINGS_FILE)
  const originalMode = (await stat(settings)).mode & 0o777
  await chmod(settings, 0o444)
  try {
    await activateButton(browser.getByRole('button', { name: 'Refresh folders' }))
    await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
    await expect(page.getByText('This folder is read-only.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  } finally {
    await chmod(settings, originalMode)
  }
  await activateButton(editor.getByRole('button', { name: 'Select photo.jpg' }))
  await page.keyboard.press('Delete')
  await expect(page.getByRole('dialog', { name: 'Remove photo from Library?' })).toBeVisible()
  await activateButton(page.getByRole('button', { name: 'Remove from Library', exact: true }))
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
    .toBe(1)
  expect(await readFile(join(reconnected, name))).toEqual(await readFile(b))
  expect((await stat(settings)).isFile()).toBe(true)
  expect(await readFile(join(first, name))).toEqual(await readFile(a))
})

test('imports a card photo into a chosen folder while keeping the card file', async ({
  irodori,
}, info) => {
  const { app, page } = irodori
  const card = info.outputPath('Card')
  const destination = info.outputPath('Shoot')
  await mkdir(card)
  await mkdir(destination)
  await setEditorContentSize(app, page, 1100, 700)
  const filename = 'DSC0001.jpg'
  await copyFile('tests/fixtures/photos/alpine-lake.jpg', join(card, filename))
  await activateButton(
    page.getByTestId('empty-library').getByRole('button', { name: 'Import your first photos' }),
  )
  await pick(app, [card])
  await activateButton(page.getByRole('button', { name: 'Choose folder', exact: true }))
  const commit = page.getByRole('button', { name: 'Import 1 photos', exact: true })
  const chooseDestination = page.getByRole('button', { name: 'Choose destination', exact: true })
  await expect(commit).toBeDisabled()
  await expectCenteredIcon(chooseDestination)
  await expectCenteredIcon(commit)
  await pick(app, [destination])
  await activateButton(chooseDestination)
  await expect(page.getByRole('dialog')).toContainText(destination)
  await expectCenteredIcon(page.getByRole('button', { name: 'Change destination', exact: true }))
  await expect(commit).toBeEnabled()
  await expectCenteredIcon(commit)
  await activateButton(commit)
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
    .toBe(1)
  expect(await readFile(join(destination, filename))).toEqual(await readFile(join(card, filename)))
  expect((await stat(join(destination, PORTABLE_SETTINGS_FILE))).isFile()).toBe(true)
})

test.describe('starting 0.3.0 over a previous installation', () => {
  test.use({
    profileSetup: {
      async run(profile) {
        const previous = join(profile, 'library')
        await mkdir(join(previous, 'originals', 'retained'), { recursive: true })
        await writeFile(
          join(previous, 'originals', 'retained', 'original.jpg'),
          'retained original bytes',
        )
        await writeFile(join(previous, 'catalog.sqlite'), 'legacy catalog sentinel')
      },
    },
  })
  test('opens the new index and leaves every old library file untouched', async ({ irodori }) => {
    expect(await irodori.page.evaluate(async () => (await window.irodori.listPhotos()).total)).toBe(
      0,
    )
    const previous = join(irodori.userDataDir, 'library')
    expect((await readdir(previous)).sort()).toEqual(['catalog.sqlite', 'originals'])
    expect(await readFile(join(previous, 'catalog.sqlite'), 'utf8')).toBe('legacy catalog sentinel')
    expect(await readFile(join(previous, 'originals', 'retained', 'original.jpg'), 'utf8')).toBe(
      'retained original bytes',
    )
    expect(
      (await stat(join(irodori.userDataDir, 'folder-library-v1', 'catalog.sqlite'))).isFile(),
    ).toBe(true)
  })
})

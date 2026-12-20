import { copyFileSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import { activateButton } from './button.helpers'
import { editorEvidence, fileHash } from './desktop-update-data.helpers'
import { build, config, feed, finishDownload, highlights, signed } from './desktop-updates.helpers'
import { expect, test } from './electron.fixture'

// Exercise the real editor, profile and closed SQLite evidence. The two
// restarts here are harness-driven, not a native Homebrew qualification.
const versions = ['0.3.9', '0.3.10', '0.3.11']
const fixtures = ['tests/fixtures/photos/alpine-lake.jpg', 'tests/fixtures/sony-zv1.ARW']
const [jpeg, raw] = fixtures.map((file) => basename(file))
test.use({
  desktopUpdates: {
    launch(index) {
      const version = versions[index]
      const next = versions[index + 1]
      const value = feed()
      if (next) {
        value.revision += index
        value.history = JSON.parse(highlights(next)).history
        value.builds = [{ ...build(next), upgradeFrom: version }]
      }
      return {
        version,
        highlights: highlights(version),
        config: next ? config : null,
        signed: next ? signed(value).toString('base64') : null,
        managed: index ? 'activation' : true,
      }
    },
  },
})

test('two managed update restarts preserve the editor workspace, history and originals', async ({
  irodori,
}, info) => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  test.setTimeout(180_000)
  const profile = realpathSync(irodori.userDataDir)
  const output = info.outputPath('photos')
  mkdirSync(output, { recursive: true })
  const photos = realpathSync(output)
  for (const file of fixtures) copyFileSync(file, join(photos, basename(file)))
  const original = () => {
    for (const file of fixtures) expect(fileHash(join(photos, basename(file)))).toBe(fileHash(file))
  }
  let { app, page } = irodori
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
  }, photos)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await activateButton(
    page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }),
  )
  await expect
    .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total), {
      timeout: 60_000,
    })
    .toBe(2)
  for (const file of [raw, jpeg]) {
    await activateButton(button(`Select ${file}`), 'pointer')
    await expect(page.getByTestId('preview-filename')).toHaveText(file)
    await expect(button(`Select ${file}`)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full', {
      timeout: 60_000,
    })
  }
  await page.getByRole('combobox', { name: 'Preview display mode' }).selectOption('sdr')
  const saved = await page.evaluate(async (filename) => {
    const api = window.irodori
    const { id } = (await api.listPhotos()).photos.find((p) => p.filename === filename)!
    const initial = await api.getEditHistory(id)
    const first = await api.updateEdits(id, { exposureEv: 0.5 }, initial.revision)
    const second = await api.updateEdits(id, { contrast: 20 }, first.revision)
    const checkpoint = await api.createEditCheckpoint({
      photoId: id,
      expectedRevision: second.revision,
      name: 'Before upgrade',
    })
    await api.undoEdit(id, second.revision)
    return { history: await api.getEditHistory(id), checkpoint }
  }, jpeg)
  expect(saved.history).toMatchObject({
    canRedo: true,
    settings: { version: 22, exposureEv: 0.5, contrast: 0 },
  })
  let baseline: ReturnType<typeof editorEvidence> | undefined
  for (const version of versions.slice(1)) {
    await activateButton(button('About Irodori'))
    await activateButton(button('Check for updates'))
    const update = button('Update & restart')
    await expect(update).toBeEnabled({ timeout: 15000 })
    await activateButton(update, 'pointer')
    await expect(page.getByRole('progressbar')).toBeVisible()
    await irodori.expectQuit(() => finishDownload(app))
    original()
    const data = editorEvidence(profile, photos)
    expect(data).toMatchObject({
      catalogVersion: 34,
      settingsVersion: 22,
      filenames: [jpeg, raw],
      mode: 'editor',
      active: jpeg,
      selected: [jpeg],
      checkpoints: 1,
      preview: 'sdr',
      snapshots: [3, 1],
      cursors: [1, 0],
    })
    baseline ??= data
    expect(data).toEqual(baseline)
    ;({ app, page } = await irodori.restart())
    await expect(page.getByTestId('app-version')).toHaveText('v' + version)
    await expect(page.getByRole('region', { name: `What’s new in ${version}` })).toContainText(
      version === '0.3.10' ? 'More room for photos' : 'Work through a folder with Codex',
    )
    await activateButton(button('Done'))
    await expect(page.getByTestId('preview-filename')).toHaveText(jpeg)
    await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
    await expect(button(`Select ${jpeg}`)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('combobox', { name: 'Preview display mode' })).toHaveValue('sdr')
    expect(
      await page.evaluate(async ({ photoId, id }) => {
        const api = window.irodori
        return {
          history: await api.getEditHistory(photoId),
          checkpoint: await api.getEditCheckpoint(photoId, id),
        }
      }, saved.checkpoint),
    ).toEqual(saved)
  }
  const [redone, undone] = await page.evaluate(async ({ photoId, revision }) => {
    const redo = await window.irodori.redoEdit(photoId, revision)
    const undo = await window.irodori.undoEdit(photoId, redo.revision)
    return [redo.settings, undo.settings]
  }, saved.history)
  expect(redone).toEqual(saved.checkpoint.settings)
  expect(undone).toEqual(saved.history.settings)
  original()
})

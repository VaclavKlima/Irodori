import { retouchGenerationAvailable } from '../src/main/retouch/provider'
import { activateButton } from './button.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { installRetouchTestProvider } from './retouch-provider.helpers'

test.skip(
  !retouchGenerationAvailable(process.env.IRODORI_RETOUCH_LINUX === '1'),
  'Requires Apple Silicon or the Linux x64 Retouch development opt-in.',
)
test.use({
  profileSetup: {
    run: async (directory) => {
      await installRetouchTestProvider(directory)
    },
  },
})

test('an object selection on a repaired photo can become a second independently undoable repair', async ({
  irodori: { app, page },
}) => {
  test.setTimeout(120_000)
  await importPhotos(
    app,
    page,
    ['assets/tests/images/raster/wikimedia/object-selection/originals/Mug_image.jpg'],
    true,
    'keyboard',
  )
  const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const edits = () => page.evaluate((id) => window.irodori.getEdits(id), photo.id)
  const panel = page.getByRole('tabpanel', { name: 'Retouch' })
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const saved = panel.getByRole('list', { name: 'Saved repairs' }).getByRole('listitem')
  const generateAndApply = async () => {
    await activateButton(button('Generate with Codex'))
    await expect(button('Apply')).toBeEnabled({ timeout: 60_000 })
    await activateButton(button('Apply'))
  }

  await activateButton(page.getByRole('tab', { name: 'Retouch' }))
  const enable = panel.getByRole('checkbox', { name: 'Enable Retouch prototype' })
  await enable.press('Space')
  await expect(enable).toBeChecked()
  await activateButton(button('Brush'))
  const viewport = page.getByTestId('preview-viewport')
  await expect(viewport).toHaveAttribute('data-retouch-brush', 'true')
  const frame = (await viewport.boundingBox())!
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height * 0.8)
  await activateButton(button('Review inputs'))
  await generateAndApply()
  await expect(saved).toHaveCount(1)
  const first = await edits()

  await activateButton(button('Select object'))
  const overlay = page.getByTestId('object-selection-overlay')
  await expect(overlay).toHaveAttribute('data-matching-grid', 'true')
  const box = (await overlay.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.65, { steps: 3 })
  await page.mouse.up()
  await activateButton(button('Create selection'))
  await expect(button('Use selection').or(panel.getByRole('alert'))).toBeVisible({
    timeout: 60_000,
  })
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await activateButton(button('Use selection'))
  await expect(button('Generate with Codex')).toBeEnabled()
  expect((await edits()).revision).toBe(first.revision)

  await generateAndApply()
  await expect(saved).toHaveCount(2)
  const both = await edits()
  expect(both.revision).toBe(first.revision + 1)
  expect(both.settings.retouch![0]).toEqual(first.settings.retouch![0])
  expect(both.settings.retouch![1].id).not.toBe(first.settings.retouch![0].id)
  await activateButton(page.getByRole('button', { name: 'Undo', exact: true }))
  await expect(saved).toHaveCount(1)
  expect((await edits()).settings.retouch).toEqual(first.settings.retouch)
  await activateButton(page.getByRole('button', { name: 'Redo', exact: true }))
  await expect(saved).toHaveCount(2)
  expect((await edits()).settings.retouch).toEqual(both.settings.retouch)
})

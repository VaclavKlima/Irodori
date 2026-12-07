import sharp from 'sharp'
import { test, expect } from './electron.fixture'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { nativeEditorInput } from './professional-editor-native.helpers'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { captureWindow } from './window-capture.helpers'

test(
  'native keyboard applies and resets working size with Console open at 1100 × 700',
  foregroundTest(
    'Native keyboard delivery and minimum-size layout require a focused desktop window.',
  ),
  async ({ irodori: { app, page, userDataDir } }, info) => {
    const source = info.outputPath('small.png')
    await sharp({ create: { width: 24, height: 16, channels: 3, background: '#837861' } })
      .png()
      .toFile(source)
    await importPhotos(app, page, [source], true, 'keyboard')
    await minimumAdjustmentWindow(app, page)
    await expect(page.getByTestId('console-panel')).toBeVisible()
    await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready')
    const input = await nativeEditorInput(app, page, userDataDir)
    try {
      await input.focus(page.getByRole('tab', { name: 'Geometry' }))
      await input.key('Down')
      const panel = page.getByRole('tabpanel', { name: 'Upscaling' })
      await expect(page.getByRole('tab', { name: 'Upscaling' })).toBeFocused()
      await input.number(panel.getByLabel('Width (px)'), '36')
      const viewport = page.getByTestId('preview-viewport')
      await expect(viewport).toHaveAttribute('data-image-width', '36')
      await expect(viewport).toHaveAttribute('data-image-height', '24')
      await expect(panel.getByLabel('Scale (×)')).toHaveValue('1.5')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await captureWindow(app, page, info.outputPath('minimum-editor.png'))
      await input.activate(panel.getByRole('button', { name: 'Reset to 1×' }))
      await expect(viewport).toHaveAttribute('data-image-width', '24')
      await expect(viewport).toHaveAttribute('data-image-height', '16')
      const id = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
      const history = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
      expect(history.snapshots.map((s) => s.settings.upscaling.scale)).toEqual([1, 1.5, 1])
    } finally {
      await input.stop()
    }
  },
)

import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { expect, test } from './electron.fixture'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { verifySplitDrag } from './split-divider.helpers'

test.use({ hdrDisplay: true })
test(
  'one held divider drag presents successive edited Sony RAW comparisons without changing the source or history',
  foregroundTest(
    'Sustained pointer capture and GPU presentation require a mapped native Editor window.',
  ),
  async ({ irodori: { app, page } }) => {
    await minimumAdjustmentWindow(app, page)
    await page.getByRole('combobox', { name: 'Preview display mode' }).selectOption('sdr')
    await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false)
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-backend', 'webgpu-hdr', { timeout: 60000 })
    const { id } = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
    const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
    const exposure = page.getByRole('spinbutton', { name: 'Exposure value', exact: true })
    await exposure.fill('1')
    await exposure.press('Enter')
    await expect.poll(history).toMatchObject({ settings: { exposureEv: 1 } })
    await expect(canvas).toHaveAttribute('data-exposure', '1')
    const edits = await history()
    const source = await canvas.getAttribute('data-presented-source-identity')
    expect(source).toBeTruthy()
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    await expect(canvas).toHaveAttribute('data-comparison', 'split')
    await verifySplitDrag(app, page)
    await page.getByRole('button', { name: 'After', exact: true }).click()
    await expect(canvas).toHaveAttribute('data-comparison', 'after')
    await expect(canvas).toHaveAttribute('data-presented-source-identity', source!)
    expect(await history()).toEqual(edits)
  },
)

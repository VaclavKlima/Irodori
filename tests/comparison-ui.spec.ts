import { openInspectorTool } from './inspector.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { activateButton } from './button.helpers'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { captureWindow } from './window-capture.helpers'
import { foregroundTest } from './foreground'
import { verifySplitDrag } from './split-divider.helpers'

const title =
  'histogram, clipping and comparison preserve edits and view, with accessible split and explicit GPU recovery'
const requiresForeground = foregroundTest(
  'The resized minimum-size Console-open comparison requires a compositor-presented window for capture on Wayland.',
)

test(title, requiresForeground, async ({ irodori }, info) => {
  test.setTimeout(90000)
  const { page } = irodori
  await importPhotos(irodori.app, page, [
    'tests/fixtures/photos/alpine-lake.jpg',
    'tests/fixtures/photos/forest-light.jpg',
  ])
  const canvas = page.getByTestId('main-preview'),
    viewport = page.getByTestId('preview-viewport')
  await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
  const histogram = page.getByRole('slider', { name: 'Histogram tonal value' })
  await expect(histogram).toHaveAttribute('aria-valuetext', /Value 128/)
  const readout = await histogram.getAttribute('aria-valuetext')
  await expect(page.getByText(readout!, { exact: true })).toHaveCount(0)
  await expect(page.locator('#histogram details')).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Preview zoom' }).selectOption('1')
  await expect(histogram).toHaveAttribute('aria-valuetext', readout!)
  await histogram.focus()
  await histogram.press('ArrowRight')
  await expect(histogram).toHaveAttribute('aria-valuenow', '129')
  await openInspectorTool(page, 'Color')
  await expect(page.getByRole('spinbutton', { name: 'Temperature value' })).toBeDisabled()
  const filename = await page.getByTestId('preview-filename').textContent()
  const id = (await page.evaluate(() => window.irodori.listPhotos())).photos.find(
    (photo) => photo.filename === filename,
  )!.id
  const initial = await page.evaluate((id) => window.irodori.getEdits(id), id)
  const comparison = page.getByRole('group', { name: 'Preview comparison' })
  await expect(comparison.getByRole('button', { name: 'After' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await comparison.getByRole('button', { name: 'Before' }).click()
  await expect(canvas).toHaveAttribute('data-comparison', 'before')
  await activateButton(comparison.getByRole('button', { name: 'After' }))
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  await canvas.focus()
  await canvas.press('y')
  await expect(canvas).toHaveAttribute('data-comparison', 'split')
  const divider = page.getByRole('slider', { name: 'Before and After divider' })
  await divider.focus()
  await divider.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', '51')
  await verifySplitDrag(irodori.app, page)
  // An interrupted capture must not keep tracking this mouse or block the next grab.
  const grip = (await divider.boundingBox())!
  const x = grip.x + grip.width / 2,
    y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  const interrupt = await divider.evaluateHandle((el) => {
    let pointer: number | undefined
    el.addEventListener(
      'pointerdown',
      (event) => {
        pointer = (event as PointerEvent).pointerId
      },
      { once: true },
    )
    return () => {
      if (pointer === undefined || !el.hasPointerCapture(pointer))
        throw new Error('Divider did not capture the new drag.')
      el.releasePointerCapture(pointer)
    }
  })
  await page.mouse.down()
  try {
    await page.mouse.move(x - 1, y)
    await interrupt.evaluate((release) => release())
    await page.mouse.move(x - 8, y)
    await expect(divider).toHaveAttribute('aria-valuenow', '70')
  } finally {
    await page.mouse.up()
    await interrupt.dispose()
  }
  await canvas.focus()
  await canvas.press('j')
  await expect(page.getByRole('button', { name: 'Shadow clipping', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await canvas.press('\\')
  await expect(canvas).toHaveAttribute('data-comparison', 'before')
  expect((await page.evaluate((id) => window.irodori.getEdits(id), id)).revision).toBe(
    initial.revision,
  )
  await openInspectorTool(page, 'Light')
  const exposure = page.getByRole('spinbutton', { name: 'Exposure value' })
  await exposure.fill('1')
  await exposure.press('Enter')
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  // The preview changes on input; statistics belong to the committed revision.
  await expect
    .poll(() => page.evaluate((id) => window.irodori.getEdits(id), id))
    .toMatchObject({ revision: initial.revision + 1, settings: { exposureEv: 1 } })
  const state = await page.evaluate((id) => window.irodori.getEdits(id), id)
  await expect(async () => {
    const stats = await page.evaluate(
      ({ photoId, revision }) => window.irodori.getPhotoStatistics(photoId, revision),
      { photoId: id, revision: state.revision },
    )
    expect(stats.visiblePixels).toBeGreaterThan(0)
  }).toPass({ timeout: 7500 })
  await expect(
    page.evaluate(({ id, revision }) => window.irodori.getPhotoStatistics(id, revision), {
      id,
      revision: state.revision - 1,
    }),
  ).rejects.toThrow(/conflict/)
  const view = await viewport.evaluate((element) => ({
    scale: (element as HTMLElement).dataset.scale,
    panX: (element as HTMLElement).dataset.panX,
    panY: (element as HTMLElement).dataset.panY,
  }))
  await canvas.evaluate((element) =>
    (element as HTMLCanvasElement)
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!
      .loseContext(),
  )
  const failure = page.getByTestId('preview-gpu-error')
  await expect(failure).toHaveAttribute('role', 'alert')
  await expect(failure).toContainText('WebGL')
  await expect(canvas).toHaveAttribute('data-editing', 'unavailable')
  expect(await page.evaluate((id) => window.irodori.getEdits(id), id)).toEqual(state)
  await activateButton(failure.getByRole('button', { name: 'Retry GPU', exact: true }))
  await expect(failure).toHaveCount(0)
  await expect(canvas).toHaveAttribute('data-editing', 'ready')
  await expect(canvas).toHaveAttribute('data-backend', 'webgl2')
  expect(await page.evaluate((id) => window.irodori.getEdits(id), id)).toEqual(state)
  expect(
    await viewport.evaluate((element) => ({
      scale: (element as HTMLElement).dataset.scale,
      panX: (element as HTMLElement).dataset.panX,
      panY: (element as HTMLElement).dataset.panY,
    })),
  ).toEqual(view)
  await comparison.getByRole('button', { name: 'Split' }).click()
  await expect(canvas).toHaveAttribute('data-comparison', 'split')
  await minimumAdjustmentWindow(irodori.app, page)
  await captureWindow(irodori.app, page, info.outputPath('comparison.png'))
  await activateButton(page.getByRole('button', { name: 'Previous photo', exact: true }))
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  await expect(page.getByRole('button', { name: 'Shadow clipping', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})

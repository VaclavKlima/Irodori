import { resolve } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { activateButton, type ButtonActivation } from './button.helpers'

export async function choose(
  app: ElectronApplication,
  page: Page,
  paths: string[],
  kind: 'photos' | 'folder' = 'photos',
  activation: ButtonActivation = 'pointer',
) {
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: !paths.length, filePaths: paths })
    },
    paths.map((path) => resolve(path)),
  )
  await activateButton(
    page.getByRole('button', { name: `Choose ${kind}`, exact: true }),
    activation,
  )
  if (!paths.length) return null
  const destination = test.info().outputPath('import-destination')
  await mkdir(destination, { recursive: true })
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
  }, destination)
  await activateButton(
    page.getByRole('button', { name: 'Choose destination', exact: true }),
    activation,
  )
  await expect(page.getByRole('button', { name: 'Change destination', exact: true })).toBeVisible()
  return destination
}

export async function importPhotos(
  app: ElectronApplication,
  page: Page,
  paths = ['tests/fixtures/photos/alpine-lake.jpg', 'tests/fixtures/photos/mountain-ridge.jpg'],
  waitForPreview = true,
  activation: ButtonActivation = 'pointer',
  completionTimeout = 30_000,
) {
  await activateButton(page.getByLabel('Import photos', { exact: true }), activation)
  await choose(app, page, paths, 'photos', activation)
  await expect(page.getByTestId('import-status')).toContainText('Ready to import', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('import-status')).toContainText(`${paths.length} awaiting checks`)
  await activateButton(
    page.getByRole('button', { name: `Import ${paths.length} photos`, exact: true }),
    activation,
  )
  await expectImportComplete(page, completionTimeout)
  if (!waitForPreview) return
  await expect(page.getByTestId('main-preview')).toBeVisible()
  await expect
    .poll(() =>
      page.getByTestId('main-preview').evaluate((image) => (image as HTMLCanvasElement).width),
    )
    .toBeGreaterThan(0)
}

export async function expectImportComplete(page: Page, timeout = 30_000) {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('task-progress')).toContainText('Import complete', {
    timeout,
  })
}

/** After review, admit one real source at a time so each publication can be observed. */
export function stepImportCopies(app: ElectronApplication, paths: string[]) {
  return app.evaluateHandle(
    (_electron, paths) => {
      const fs = process.getBuiltinModule('fs') as typeof import('node:fs')
      const { Readable } = process.getBuiltinModule('stream') as typeof import('node:stream')
      const original = fs.createReadStream
      const sources = new Set(paths)
      const waiting: (() => void)[] = []
      fs.createReadStream = (path, options) => {
        if (!sources.delete(String(path))) return original(path, options)
        const admitted = new Promise<void>((resolve) => waiting.push(resolve))
        return Readable.from(
          (async function* () {
            await admitted
            yield* original(path, options)
          })(),
        ) as import('node:fs').ReadStream
      }
      process.getBuiltinModule('module').syncBuiltinESMExports()
      return {
        waiting: () => waiting.length,
        next: () => waiting.shift()!(),
        restore: () => {
          fs.createReadStream = original
          process.getBuiltinModule('module').syncBuiltinESMExports()
          for (const release of waiting.splice(0)) release()
        },
      }
    },
    paths.map((path) => resolve(path)),
  )
}

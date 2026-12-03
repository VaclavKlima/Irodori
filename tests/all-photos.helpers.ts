import type { ElectronApplication, Page } from '@playwright/test'
import { test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { importPhotos } from './import.helpers'

export async function browseSources(dates: (string | null)[], prefix = 'browse-photo') {
  const directory = test.info().outputPath(`${prefix}-sources`)
  await mkdir(directory, { recursive: true })
  const paths: string[] = []
  for (const [index, date] of dates.entries()) {
    const path = join(directory, `${prefix}-${String(index).padStart(3, '0')}.jpg`)
    await sharp({
      create: {
        width: 96,
        height: 64,
        channels: 3,
        background: { r: index % 256, g: Math.floor(index / 256) * 60, b: 100 },
      },
    })
      .withExif({
        IFD0: {
          Make: 'Irodori fixture',
          Model: 'Browse camera',
          ImageDescription: `Browser fixture ${index}`,
        },
        IFD2: { LensModel: 'Browse lens', ...(date ? { DateTimeOriginal: date } : {}) },
      })
      .jpeg({ quality: 95 })
      .toFile(path)
    paths.push(path)
  }
  return paths
}

export async function seedLargeBrowser(app: ElectronApplication, page: Page, count: number) {
  const paths = await browseSources(Array<string>(count).fill('2026:10:04 12:30:00'))
  // This is fixture setup, not an import benchmark: publishing hundreds of portable
  // records can outlast the small-import deadline before the first browsing assertion.
  const completionTimeout = Math.max(30_000, count * 500)
  test.setTimeout(test.info().timeout + completionTimeout - 30_000)
  await importPhotos(app, page, paths, false, 'pointer', completionTimeout)
  return paths
}

export async function holdBrowseSelections(app: ElectronApplication) {
  return app.evaluateHandle(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers
    const channels = ['browse:range', 'browse:section']
    const originals = channels.map((channel) => handlers.get(channel)!)
    const calls: { channel: string; query: unknown; release: () => void }[] = []
    for (const [index, channel] of channels.entries()) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (...args) => {
        const result = await originals[index](...args)
        return new Promise((resolve) => {
          calls.push({ channel, query: args[1], release: () => resolve(result) })
        })
      })
    }
    return {
      calls,
      restore: () => {
        for (const call of calls) call.release()
        for (const [index, channel] of channels.entries()) {
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, originals[index])
        }
      },
    }
  })
}

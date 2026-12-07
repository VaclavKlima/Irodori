import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertTestWindowPolicy,
  launchPackagedTestElectron,
} from '../scripts/electron-test-launch.mjs'
import { foregroundTest, requiresForeground } from './foreground'

test(
  'an edited library written by the previous worker runtime reopens and remains writable',
  foregroundTest('Exercises two actual packaged main entries against one isolated profile.'),
  // eslint-disable-next-line no-empty-pattern -- The shared packaged launcher owns both sessions.
  async ({}, info) => {
    requiresForeground(test, 'Real packaged upgrade.')
    const previous = process.env.IRODORI_PREVIOUS_PACKAGED_EXECUTABLE
    const current = process.env.IRODORI_PACKAGED_EXECUTABLE
    test.skip(
      !previous || !current,
      'Supply both the previous and candidate host-native executables.',
    )
    expect(await realpath(previous!)).not.toBe(await realpath(current!))
    test.setTimeout(120000)
    const profile = await mkdtemp(join(tmpdir(), 'irodori-worker-upgrade-'))
    const folder = info.outputPath('external-folder')
    const fixture = 'tests/fixtures/sony-zv1.ARW'
    const original = join(folder, 'sony-zv1.ARW')
    async function withPackage<T>(
      executablePath: string,
      phase: string,
      check: (app: ElectronApplication, page: Page) => Promise<T>,
    ) {
      const session = await launchPackagedTestElectron({
        executablePath,
        userDataDir: profile,
        artifacts: info.outputPath(phase),
      })
      try {
        const page = await session.app.firstWindow()
        await expect(page.getByTestId('workspace')).toBeVisible()
        const root = await session.app.evaluate(({ app }) => app.getAppPath())
        const node = join(root, `node_modules/node-${process.platform}-${process.arch}/bin/node`)
        return {
          version: execFileSync(node, ['--version'], { encoding: 'utf8' }).trim(),
          value: await check(session.app, page),
        }
      } finally {
        try {
          await session.app.close()
        } finally {
          if (session.child.exitCode === null) session.child.kill('SIGKILL')
          await assertTestWindowPolicy(session.evidenceFile)
        }
      }
    }
    try {
      await mkdir(folder, { recursive: true })
      await copyFile(fixture, original)
      const before = await withPackage(previous!, 'before', async (app, page) => {
        await app.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, folder)
        await page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }).click()
        await expect
          .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
          .toBe(1)
        return page.evaluate(async () => {
          const [photo] = (await window.irodori.listPhotos()).photos
          const initial = await window.irodori.getEditHistory(photo.id)
          await window.irodori.updateEdits(photo.id, { exposureEv: 0.25 }, initial.revision)
          const { settings, snapshots, cursor, revision } = await window.irodori.getEditHistory(
            photo.id,
          )
          return { id: photo.id, hash: photo.sourceSha256, settings, snapshots, cursor, revision }
        })
      })
      const fixtureBytes = await readFile(fixture)
      expect(before.value.hash).toBe(createHash('sha256').update(fixtureBytes).digest('hex'))
      expect(before.value.settings.exposureEv).toBe(0.25)
      expect(before.value.snapshots).toHaveLength(2)
      const after = await withPackage(current!, 'after', async (_app, page) => {
        const { id, hash, settings, snapshots, cursor, revision } = before.value
        const catalog = await page.evaluate(() => window.irodori.listPhotos())
        expect(catalog.total).toBe(1)
        expect(catalog.photos[0]).toMatchObject({ id, sourceSha256: hash })
        expect(await page.evaluate((id) => window.irodori.getEditHistory(id), id)).toMatchObject({
          settings,
          snapshots,
          cursor,
          revision,
        })
        const undone = await page.evaluate(
          ({ id, revision }) => window.irodori.undoEdit(id, revision),
          { id, revision },
        )
        expect(undone.settings.exposureEv).toBe(0)
        const redone = await page.evaluate(
          ({ id, revision }) => window.irodori.redoEdit(id, revision),
          { id, revision: undone.revision },
        )
        expect(redone.settings).toEqual(settings)
      })
      expect(after.version).not.toBe(before.version)
      expect((await readFile(original)).equals(fixtureBytes)).toBe(true)
      await info.attach('packaged-worker-upgrade', {
        contentType: 'application/json',
        body: JSON.stringify({
          from: before.version,
          to: after.version,
          sourceSha256: before.value.hash,
        }),
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  },
)

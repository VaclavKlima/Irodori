import { expect, test, type ElectronApplication, type Page, type TestInfo } from '@playwright/test'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import {
  assertTestWindowPolicy,
  launchPackagedTestElectron,
  launchTestElectron,
} from '../scripts/electron-test-launch.mjs'
import {
  desktopChanges,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopRelease,
} from '../src/main/desktop-releases'
import { desktopUpdateSource } from '../src/main/desktop-update-source'
import { bundledHistory } from '../src/main/desktop-update-store'
import { SETTINGS_VERSION } from '../src/shared/edits'
import { skyModelNotice } from '../src/shared/sky-model-license'
import { fileHash, migrationEvidence } from './desktop-update-data.helpers'
import { highlights, links } from './desktop-updates.helpers'
import { foregroundTest, requiresForeground } from './foreground'

// Neither the legacy editor nor an isolated packaged launch can fetch a feed.
// Only the separate unpackaged fixture can receive an in-memory response.
const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string
const executable = 'Irodori.app/Contents/MacOS/Irodori'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const notes = (page: Page) => page.getByRole('region', { name: `What’s new in ${version}` })

async function expectHighlights(page: Page, changes: DesktopRelease[]) {
  await expect(notes(page)).toBeVisible()
  await expect(notes(page).getByLabel('Installed release highlights').locator('p')).toHaveText(
    [
      ...changes
        .filter((c) => c.migrationWarning)
        .map((c) => `${c.version} · ${c.migrationWarning}`),
      ...[...changes].reverse().map((c) => `${c.version} · ${c.title}\n${c.highlight}`),
      skyModelNotice,
    ],
    { useInnerText: true },
  )
}

async function rehearsal() {
  requiresForeground(test, 'Real offline Mac package migration and relaunch.')
  const root = process.env.IRODORI_MAC_REHEARSAL
  test.skip(
    !root || process.platform !== 'darwin' || process.arch !== 'arm64',
    'Prepare a local Mac rehearsal.',
  )
  expect(process.env.IRODORI_DESKTOP_UPDATE_CONFIG).toBeUndefined()
  expect(realpathSync(root!)).toBe(root)
  expect(dirname(root!)).toBe(resolve('artifacts'))
  expect(basename(root!)).toMatch(/^mac-rehearsal-[a-zA-Z0-9]{6}$/)
  expect(lstatSync(root!).uid).toBe(process.getuid!())
  expect(lstatSync(root!).mode & 0o777).toBe(0o700)
  const wrapped = join(root!, 'wrapped')
  const current = join(wrapped, 'unpacked', executable)
  const legacy = join(root!, '0.3.6/dist/Irodori-darwin-arm64', executable)
  for (const path of [current, legacy]) expect(realpathSync(path)).toBe(path)
  expect(process.env.IRODORI_PACKAGED_EXECUTABLE).toBe(current)
  const history = await bundledHistory(
    join(wrapped, 'unpacked/Irodori.app/Contents/Resources/app'),
    version,
  )
  expect(history).toEqual(JSON.parse(highlights(version)).history)
  return { root: root!, legacy, current, wrapped, history }
}

async function run<T>(
  session: Awaited<ReturnType<typeof launchPackagedTestElectron>>,
  check: (app: ElectronApplication, page: Page) => Promise<T>,
) {
  const { app, child, evidenceFile } = session
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('workspace')).toBeVisible()
    return await check(app, page)
  } finally {
    try {
      await app.close()
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill('SIGKILL')
        await exited
      }
      await assertTestWindowPolicy(evidenceFile)
    }
  }
}

async function packaged<T>(
  info: TestInfo,
  profile: string,
  executablePath: string,
  phase: string,
  check: (app: ElectronApplication, page: Page) => Promise<T>,
) {
  const session = await launchPackagedTestElectron({
    executablePath,
    userDataDir: profile,
    artifacts: info.outputPath(phase),
  })
  return run(session, async (app, page) => {
    const identity = await app.evaluate(({ app }) => ({
      path: process.execPath,
      session: app.getPath('sessionData'),
      version: app.getVersion(),
    }))
    expect(identity).toEqual({
      path: executablePath,
      session: profile,
      version: phase === 'legacy' ? '0.3.6' : version,
    })
    return check(app, page)
  })
}

test(
  'an unmodified Mac 0.3.6 library migrates once and keeps edits, checkpoint, backup and originals offline',
  foregroundTest('Runs both packaged editors and restarts the re-extracted candidate.'),
  // eslint-disable-next-line no-empty-pattern -- The shared packaged launcher owns the sessions.
  async ({}, info) => {
    test.setTimeout(180_000)
    const { legacy, current, history: releases } = await rehearsal()
    const work = mkdtempSync(join(realpathSync(tmpdir()), 'manual-migration-'))
    const profile = join(work, 'profile')
    const photos = join(work, 'photos')
    const fixture = 'tests/fixtures/photos/alpine-lake.jpg'
    const original = join(photos, basename(fixture))
    const record = join(profile, 'desktop-updates.json')
    try {
      mkdirSync(profile)
      mkdirSync(photos)
      copyFileSync(fixture, original)
      const saved = await packaged(info, profile, legacy, 'legacy', async (app, page) => {
        await app.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, photos)
        await page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }).click()
        await expect(page.getByTestId('preview-filename')).toHaveText(basename(fixture))
        return page.evaluate(async () => {
          const api = window.irodori
          const [photo] = (await api.listPhotos()).photos
          await api.setPreviewPreference('sdr')
          const initial = await api.getEditHistory(photo.id)
          const edited = await api.updateEdits(photo.id, { exposureEv: 0.5 }, initial.revision)
          const checkpoint = await api.createEditCheckpoint({
            photoId: photo.id,
            name: 'Before upgrade',
            expectedRevision: edited.revision,
          })
          return { checkpoint, history: await api.getEditHistory(photo.id) }
        })
      })
      expect(saved.history.settings).toMatchObject({ version: 21, exposureEv: 0.5 })
      expect(saved.history.snapshots).toHaveLength(2)
      expect(existsSync(record)).toBe(false)
      const before = migrationEvidence(profile, photos)
      expect(before).toEqual({
        catalog: { user_version: 33 },
        folder: { version: 21, histories: 1, checkpoints: 1, snapshots: 2 },
        backups: [],
      })
      const database = fileHash(join(photos, 'Irodori.settings.sqlite'))
      const { photoId } = saved.history
      const settings = { ...saved.history.settings, version: SETTINGS_VERSION }
      const snapshots = saved.history.snapshots.map((s) => ({
        ...s,
        settings: { ...s.settings, version: SETTINGS_VERSION },
      }))
      for (const phase of ['upgrade', 'restart']) {
        await packaged(info, profile, current, phase, async (_app, page) => {
          await expect(page.getByTestId('preview-filename')).toHaveText(basename(fixture))
          await expect(page.getByRole('combobox', { name: 'Preview display mode' })).toHaveValue(
            'sdr',
          )
          await expect.poll(() => existsSync(record)).toBe(true)
          expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({
            lastLaunch: version,
            notesFrom: null,
            checkedAt: 0,
            trusted: null,
          })
          await expect(notes(page)).toBeHidden()
          await button(page, 'About Irodori').click()
          await expect(button(page, 'Check for updates')).toBeDisabled()
          await button(page, 'What’s new').click()
          await expectHighlights(page, releases.slice(-1))
          await button(page, 'Done').click()
          const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
          expect(history).toMatchObject({
            photoId,
            cursor: saved.history.cursor,
            settings,
            snapshots,
          })
          expect(
            await page.evaluate(
              ({ photoId, id }) => window.irodori.getEditCheckpoint(photoId, id),
              saved.checkpoint,
            ),
          ).toEqual({ ...saved.checkpoint, settings })
          if (phase === 'upgrade') {
            expect(history.revision).toBe(saved.history.revision)
            const redone = await page.evaluate(async ({ photoId, revision }) => {
              const undone = await window.irodori.undoEdit(photoId, revision)
              const redo = await window.irodori.redoEdit(photoId, undone.revision)
              return [undone.settings, redo.settings]
            }, history)
            expect(redone).toEqual(snapshots.map((s) => s.settings))
          }
        })
        const after = migrationEvidence(profile, photos)
        expect(after).toEqual({
          catalog: { user_version: 34 },
          folder: { ...before.folder, version: 22 },
          backups: [{ folder: before.folder, sha256: database }],
        })
        expect(fileHash(original)).toBe(fileHash(fixture))
      }
    } finally {
      rmSync(work, { recursive: true })
    }
  },
)

test(
  'the staged manual offer selects the real ZIP and the packaged editor shows skipped notes only once',
  foregroundTest('Hands an update-aware fixture profile to the offline packaged editor.'),
  // eslint-disable-next-line no-empty-pattern -- Both launches use the shared isolated launchers.
  async ({}, info) => {
    test.setTimeout(120_000)
    const { root, current, wrapped, history } = await rehearsal()
    const config = JSON.parse(readFileSync(join(root, 'test.json'), 'utf8'))
    const source = desktopUpdateSource(config)
    const signed = readFileSync(join(root, 'pages/updates/desktop-v1.signed'))
    const feed = verifyDesktopFeed(signed, source.keys, source.minimumRevision)
    expect(feed.history).toEqual(history)
    const [build] = feed.builds
    expect(build).toMatchObject({
      version,
      installation: 'manual',
      platform: 'darwin',
      arch: 'arm64',
    })
    await verifyDesktopArchive(join(wrapped, basename(build.url)), build)
    const from = '0.3.8'
    const changes = desktopChanges(feed.history, from, version)
    const profile = mkdtempSync(join(realpathSync(tmpdir()), 'manual-notes-'))
    try {
      const fixture = await launchTestElectron({
        userDataDir: profile,
        artifacts: info.outputPath('discovery'),
        desktopUpdates: {
          version: from,
          highlights: highlights(from),
          config,
          signed: signed.toString('base64'),
          hostRuntime: true,
        },
      })
      await run(fixture, async (app, page) => {
        const update = button(page, 'Update')
        await expect(update).toBeVisible({ timeout: 30_000 })
        await expect(page.locator('#status-update')).toBeHidden()
        await update.click()
        await expect(page.locator('[data-migration-warning]')).toContainText('0.3.9')
        await expect(button(page, 'Restart & update')).toHaveCount(0)
        await button(page, 'View instructions').click()
        await expect(page.getByLabel('Expected SHA-256')).toHaveText(build.sha256)
        await expect(page.getByLabel('Verification command')).toHaveText(
          `shasum -a 256 ${basename(build.url)}`,
        )
        await button(page, 'Release & sources').click()
        await button(page, 'Download in browser').click()
        await expect.poll(() => links(app)).toEqual([build.releaseUrl, build.url])
      })
      for (const phase of ['updated', 'offline']) {
        await packaged(info, profile, current, phase, async (_app, page) => {
          if (phase === 'offline') {
            await button(page, 'About Irodori').click()
            await expect(button(page, 'What’s new')).toBeEnabled()
            await expect(notes(page)).toBeHidden()
            await button(page, 'What’s new').click()
          }
          await expectHighlights(page, changes)
          await expect(notes(page)).not.toContainText('Codex Console startup')
          await expect(notes(page).locator('[data-migration-warning]')).toContainText('0.3.9')
          await button(page, 'Done').click()
          await expect(notes(page)).toBeHidden()
        })
      }
    } finally {
      rmSync(profile, { recursive: true })
    }
  },
)

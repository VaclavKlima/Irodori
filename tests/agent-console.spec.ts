import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test, expect } from './electron.fixture'
import { activateButton } from './button.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { importPhotos } from './import.helpers'
import { agentCliFixture, runAgentHook } from './agent-cli.helpers'
import {
  config,
  feed,
  finishDownload,
  highlights,
  signed,
  updateActions,
} from './desktop-updates.helpers'
import { agentTools } from '../src/main/agent/policy'
import type { ElectronApplication, Page } from '@playwright/test'
import { openInspectorTool } from './inspector.helpers'
import { foregroundTest } from './foreground'

async function configure(irodori: { app: ElectronApplication; page: Page; userDataDir: string }) {
  const executable = await agentCliFixture(irodori.userDataDir)
  await irodori.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, executable)
  expect(await irodori.page.evaluate(() => window.irodori.chooseAgentExecutable())).toBe(true)
  await activateButton(irodori.page.getByTestId('console-toggle'))
  await activateButton(irodori.page.getByRole('button', { name: 'Connect Codex', exact: true }))
  await expect(irodori.page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  const file = join(irodori.userDataDir, 'agent/workspace/fixture-connection.json')
  await expect
    .poll(async () => {
      try {
        return JSON.parse(await readFile(file, 'utf8')).session
      } catch {
        return null
      }
    })
    .toBeTruthy()
  const fixture = JSON.parse(await readFile(file, 'utf8'))
  const env = {
    IRODORI_AGENT_CONNECTION: JSON.stringify(fixture.connection),
    IRODORI_AGENT_REQUEST: join(irodori.userDataDir, 'agent/workspace/request.json'),
    IRODORI_AGENT_TOOLS: JSON.stringify(agentTools),
  }
  return { fixture, env }
}

function managedTransport(env: Record<string, string>) {
  return new StdioClientTransport({
    command: process.execPath,
    args: [resolve('out/main/editor-mcp.js')],
    env: {
      ...(process.env as Record<string, string>),
      ...env,
      IRODORI_PROFILE: '/nonexistent/wrong-instance',
    },
  })
}

test('one terminal survives close and workspace changes; restart waits for Resume or New conversation', async ({
  irodori,
}) => {
  const { page } = irodori
  const { fixture, env } = await configure(irodori)
  await expect(page.locator('.xterm-rows')).toContainText('IRODORI TEST CODEX')
  await page.locator('.xterm').evaluate((element) => {
    element.setAttribute('data-terminal-identity', 'retained')
  })
  const first = await page.evaluate(() => window.irodori.getAgentSession())
  await activateButton(page.getByRole('button', { name: 'Close agent console' }))
  await expect(page.getByTestId('console-panel')).toBeHidden()
  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  await activateButton(page.getByTestId('console-toggle'))
  await expect(page.locator('.xterm')).toHaveAttribute('data-terminal-identity', 'retained')
  expect((await page.evaluate(() => window.irodori.getAgentSession())).sessionId).toBe(
    first.sessionId,
  )
  await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
  await expect(page.locator('.xterm')).toHaveAttribute('data-terminal-identity', 'retained')
  await runAgentHook(env, {
    hook_event_name: 'UserPromptSubmit',
    session_id: fixture.session,
    turn_id: 'first',
    prompt: 'Describe available photo tools.',
  })
  const reopened = await irodori.restart()
  await expect(
    reopened.page.getByRole('button', { name: 'Resume conversation', exact: true }),
  ).toBeVisible()
  expect(await reopened.page.evaluate(() => window.irodori.getAgentSession())).toMatchObject({
    status: 'choice',
    output: [],
  })
  await activateButton(reopened.page.getByRole('button', { name: 'New conversation', exact: true }))
  await expect(reopened.page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  expect((await reopened.page.evaluate(() => window.irodori.getAgentSession())).resumable).toBe(
    false,
  )
})

test('managed MCP attaches to this instance, freezes targets, shares Undo/Redo and denies repeated conflicts and unrelated tools', async ({
  irodori,
}, info) => {
  test.setTimeout(90000)
  const { page } = irodori
  await importPhotos(irodori.app, page, undefined, true, 'keyboard')
  const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const [a, b] = photos
  await page.getByRole('combobox', { name: 'Photo folder' }).selectOption('')
  await activateButton(page.getByRole('button', { name: `Select ${a.filename}`, exact: true }))
  const { fixture, env } = await configure(irodori)
  const hook = JSON.parse(
    await runAgentHook(env, {
      hook_event_name: 'UserPromptSubmit',
      session_id: fixture.session,
      turn_id: 'one',
      prompt: 'Brighten the current photo.',
    }),
  )
  const context = JSON.parse(hook.hookSpecificOutput.additionalContext.split('\n')[1])
  expect(context).toMatchObject({ active: { photoId: a.id, revision: 0 }, development: false })
  const transport = managedTransport(env)
  const client = new Client({ name: 'managed-console-test', version: '1' })
  try {
    await client.connect(transport)
    const listed = (await client.listTools()).tools
    expect(listed.map((tool) => tool.name).sort()).toEqual([...agentTools].sort())
    expect(listed.every((tool) => tool.inputSchema.required?.includes('requestId'))).toBe(true)
    const call = (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: { ...args, requestId: context.requestId } })
    expect(context.folder).toBeUndefined()
    expect((await call('irodori_list_folder_photos')).isError).toBe(true)
    expect((await call('irodori_navigate_folder', { steps: 1 })).isError).toBe(true)
    await activateButton(page.getByRole('button', { name: `Select ${b.filename}`, exact: true }))
    const frozen = await call('irodori_get_editor_context')
    expect(frozen.isError, JSON.stringify(frozen.content)).not.toBe(true)
    expect(frozen.structuredContent).toMatchObject({
      active: { photoId: a.id },
      requestId: context.requestId,
    })
    expect(
      (
        await call('irodori_update_edits', {
          photoId: b.id,
          expectedRevision: 0,
          patch: { exposureEv: 1 },
        })
      ).isError,
    ).toBe(true)
    expect(
      (
        await call('irodori_update_edits', {
          photoId: a.id,
          expectedRevision: 0,
          patch: { exposureEv: 0.5 },
        })
      ).isError,
    ).not.toBe(true)
    expect(await page.evaluate((id) => window.irodori.getEdits(id), b.id)).toMatchObject({
      revision: 0,
    })
    await expect(page.getByTestId('preview-filename')).toHaveText(a.filename)
    await expect(page.getByTestId(`photo-card-${a.id}`)).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId(`photo-card-${b.id}`)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('spinbutton', { name: 'Exposure value', exact: true })).toHaveValue(
      '0.50',
    )
    await activateButton(page.getByRole('button', { name: 'Undo', exact: true }))
    await expect(page.getByRole('spinbutton', { name: 'Exposure value', exact: true })).toHaveValue(
      '0.00',
    )
    await activateButton(page.getByRole('button', { name: 'Redo', exact: true }))
    await expect(page.getByRole('spinbutton', { name: 'Exposure value', exact: true })).toHaveValue(
      '0.50',
    )
    expect(
      (
        await call('irodori_update_edits', {
          photoId: a.id,
          expectedRevision: 1,
          patch: { exposureEv: 0.75 },
        })
      ).isError,
    ).toBe(true)
    const refreshed = await call('irodori_get_edits', { photoId: a.id })
    expect(refreshed.structuredContent).toMatchObject({ revision: 3 })
    expect(
      (
        await call('irodori_update_edits', {
          photoId: a.id,
          expectedRevision: 3,
          patch: { exposureEv: 0.75 },
        })
      ).isError,
    ).not.toBe(true)
    await page.evaluate((id) => window.irodori.updateEdits(id, { exposureEv: 1 }, 4), a.id)
    expect(
      (
        await call('irodori_update_edits', {
          photoId: a.id,
          expectedRevision: 4,
          patch: { exposureEv: 0 },
        })
      ).isError,
    ).toBe(true)
    expect(await page.evaluate((id) => window.irodori.getEdits(id), a.id)).toMatchObject({
      revision: 5,
      settings: { exposureEv: 1 },
    })
    const denied = JSON.parse(
      await runAgentHook(env, {
        hook_event_name: 'PreToolUse',
        session_id: fixture.session,
        turn_id: 'one',
        tool_name: 'Bash',
        tool_input: { command: 'anything' },
      }),
    )
    expect(denied.hookSpecificOutput.permissionDecision).toBe('deny')
    const wrongToken = await fetch(`http://127.0.0.1:${fixture.connection.port}/editor`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${'f'.repeat(64)}` },
      body: JSON.stringify({ operation: 'irodori_get_edits', photoId: a.id }),
    })
    expect(wrongToken.status).toBe(403)
    try {
      await expect
        .poll(
          async () => {
            const source = await page.evaluate(() => window.irodori.getPreviewDiagnostics())
            return {
              photoId: source.photoId,
              revision: source.revision,
              sourceStage: source.loadingStage,
              presentedPhotoId: source.presentation?.photoId,
              presentedRevision: source.presentation?.revision,
              presentationStage: source.presentation?.stage,
            }
          },
          { timeout: 10000, message: 'The final confirmed edit must remain available to Crop.' },
        )
        .toEqual({
          photoId: a.id,
          revision: 5,
          sourceStage: 'prepared',
          presentedPhotoId: a.id,
          presentedRevision: 5,
          presentationStage: 'presented',
        })
      const canvas = page.getByTestId('main-preview')
      await expect(canvas).toHaveAttribute('aria-label', a.filename)
      await expect(canvas).toHaveAttribute('data-editing', 'ready')
      await expect(canvas).toBeVisible()
      await expect(page.getByTestId('preview-resolution')).toContainText('Full resolution')
      await expect(
        page.getByTestId('preview-resolution').getByRole('button', { name: 'Retry', exact: true }),
      ).toHaveCount(0)
      await openInspectorTool(page, 'Crop')
      await activateButton(page.getByRole('button', { name: 'Crop and straighten', exact: true }))
    } catch (error) {
      const cropDisabled = await page
        .getByRole('button', { name: 'Crop and straighten', exact: true })
        .evaluateAll(([button]) => (button as HTMLButtonElement | undefined)?.disabled)
      const availability = await page.evaluate(async (photoId) => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]'),
          resolution = document.querySelector('[data-testid="preview-resolution"]'),
          edits = await window.irodori.getEdits(photoId)
        return {
          expected: { photoId, revision: 5 },
          confirmed: { photoId: edits.photoId, revision: edits.revision },
          canvas: canvas
            ? {
                label: canvas.getAttribute('aria-label'),
                width: canvas.width,
                height: canvas.height,
                visibility: getComputedStyle(canvas).visibility,
                dataset: { ...canvas.dataset },
              }
            : null,
          availability: {
            text: resolution?.textContent,
            title: resolution?.getAttribute('title'),
            description: resolution?.getAttribute('aria-description'),
          },
          diagnostics: await window.irodori.getPreviewDiagnostics(),
        }
      }, a.id)
      await info.attach('preview-availability-before-crop', {
        body: JSON.stringify({ ...availability, cropDisabled }, null, 2),
        contentType: 'application/json',
      })
      throw error
    }
    await expect(
      runAgentHook(env, {
        hook_event_name: 'UserPromptSubmit',
        session_id: fixture.session,
        turn_id: 'crop',
        prompt: 'Edit this crop.',
      }),
    ).rejects.toThrow('crop')
    await activateButton(page.getByRole('button', { name: 'Cancel crop', exact: true }))
    await runAgentHook(env, {
      hook_event_name: 'Stop',
      session_id: fixture.session,
      turn_id: 'one',
    })
    expect((await call('irodori_get_edits', { photoId: a.id })).isError).toBe(true)
  } finally {
    const cancel = page.getByRole('button', { name: 'Cancel crop', exact: true })
    if (await cancel.isVisible()) await activateButton(cancel)
    await client.close()
    await transport.close()
  }
})

test.describe('managed update during a Console request', () => {
  test.use({
    desktopUpdates: {
      launch: () => ({
        version: '0.3.9',
        highlights: highlights('0.3.9'),
        config,
        signed: signed(feed()).toString('base64'),
        managed: true,
      }),
    },
  })

  test('an active folder turn blocks restart and ending it never resumes consent', async ({
    irodori,
  }) => {
    const { app, page } = irodori
    await importPhotos(app, page, undefined, true, 'keyboard')
    const { env, fixture } = await configure(irodori)
    const hook = (event: string, turn: string) =>
      runAgentHook(env, { hook_event_name: event, session_id: fixture.session, turn_id: turn })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await activateButton(button('About Irodori'))
    await activateButton(button('Check for updates'))
    const prompt = JSON.parse(await hook('UserPromptSubmit', 'first'))
    const context = JSON.parse(prompt.hookSpecificOutput.additionalContext.split('\n')[1])
    expect(context.folder.total).toBe(2)
    await activateButton(button('Update & restart'))
    await expect(page.getByText('Finish active work before updating.')).toBeVisible()
    expect(await updateActions(app)).toEqual([])
    await hook('Stop', 'first')
    await activateButton(button('Try again'))
    await activateButton(button('Update & restart'))
    await expect(page.getByRole('progressbar')).toBeVisible()

    // No renderer input: the prompt itself, not a click, must disarm restart.
    await hook('UserPromptSubmit', 'second')
    await hook('Interrupt', 'second')
    await expect(page.getByText(/won’t restart on its own/)).toBeVisible()
    await finishDownload(app)
    await expect(button('Update ready')).toBeVisible()
    expect(await updateActions(app)).toEqual(['download'])
    await irodori.expectQuit(() => activateButton(button('Restart & update')))
  })
})

test('Console lists and navigates the original folder, including unselected photos, without retargeting', async ({
  irodori,
}, info) => {
  const { app, page } = irodori
  await importPhotos(
    app,
    page,
    ['alpine-lake', 'mountain-ridge', 'forest-light'].map(
      (name) => `tests/fixtures/photos/${name}.jpg`,
    ),
    true,
    'keyboard',
  )
  const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const [a, b, c] = photos
  const picker = page.getByRole('combobox', { name: 'Photo folder' })
  await expect(picker).toHaveValue(a.folderId!)
  await activateButton(page.getByTestId(`photo-card-${a.id}`))
  const { fixture, env } = await configure(irodori)
  const hook = JSON.parse(
    await runAgentHook(env, {
      hook_event_name: 'UserPromptSubmit',
      session_id: fixture.session,
      turn_id: 'folder',
      prompt: 'Go forward two, back one, and brighten the last photo in this folder.',
    }),
  )
  const context = JSON.parse(hook.hookSpecificOutput.additionalContext.split('\n')[1])
  expect(context.folder).toEqual({ name: 'import-destination', total: 3, cursor: 0 })
  expect(context.selectionTotal).toBe(1)
  const transport = managedTransport(env)
  const client = new Client({ name: 'folder-navigation-test', version: '1' })
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: { ...args, requestId: context.requestId } })
  const move = (steps: number) => call('irodori_navigate_folder', { steps })
  const edit = (photoId: string) =>
    call('irodori_update_edits', { photoId, expectedRevision: 0, patch: { exposureEv: 0.5 } })
  const filename = page.getByTestId('preview-filename')
  try {
    await client.connect(transport)
    const listed = await call('irodori_list_folder_photos')
    expect(listed.structuredContent).toEqual({
      ...context.folder,
      offset: 0,
      nextOffset: null,
      photos: photos.map(({ id, filename }, index) => ({
        index,
        photoId: id,
        filename,
        revision: 0,
      })),
    })
    expect((await call('irodori_list_folder_photos', { folderId: 'other' })).isError).toBe(true)
    expect((await move(2)).structuredContent).toMatchObject({ photoId: c.id, index: 2 })
    await expect(filename).toHaveText(c.filename)
    expect((await move(1)).isError).toBe(true)
    expect((await move(-1)).structuredContent).toMatchObject({ photoId: b.id, index: 1 })
    await expect(filename).toHaveText(b.filename)
    expect((await edit(c.id)).isError).not.toBe(true)
    await expect(filename).toHaveText(c.filename)
    await expect(page.getByTestId(`photo-card-${a.id}`)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
    expect((await call('irodori_get_editor_context')).structuredContent).toMatchObject({
      active: { photoId: a.id },
      folder: { cursor: 1 },
    })

    const other = info.outputPath('other-folder')
    await mkdir(other)
    await copyFile('tests/fixtures/photos/coastal-dunes.jpg', join(other, 'other.jpg'))
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, other)
    await activateButton(page.getByRole('button', { name: 'Open Folder', exact: true }))
    await expect(filename).toHaveText('other.jpg')
    const outside = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
    expect(outside.filename).toBe('other.jpg')
    expect((await edit(outside.id)).isError).toBe(true)
    expect((await move(1)).isError).toBe(true)
    expect((await call('irodori_list_folder_photos')).structuredContent).toMatchObject({
      name: 'import-destination',
      total: 3,
      cursor: 1,
    })
    expect((await edit(b.id)).isError).not.toBe(true)
    await expect(filename).toHaveText('other.jpg')
    expect(await page.evaluate((id) => window.irodori.getEdits(id), outside.id)).toMatchObject({
      revision: 0,
    })
  } finally {
    await client.close()
    await transport.close()
  }
})

test('Follow edits tracks managed changes across the frozen selection without taking focus or changing targets', async ({
  irodori,
}) => {
  const { page } = irodori
  await importPhotos(irodori.app, page, undefined, true, 'keyboard')
  const [a, b] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  await activateButton(page.getByTestId(`photo-card-${a.id}`))
  await page.getByTestId(`photo-card-${b.id}`).click({ modifiers: ['Shift'] })
  await expect(page.getByTestId('selection-count')).toHaveText('2 selected')
  const { fixture, env } = await configure(irodori)
  const follow = page.getByRole('checkbox', { name: 'Follow edits' })
  await expect(follow).toBeChecked()
  const hook = JSON.parse(
    await runAgentHook(env, {
      hook_event_name: 'UserPromptSubmit',
      session_id: fixture.session,
      turn_id: 'follow',
      prompt: 'Adjust both selected photographs.',
    }),
  )
  const { requestId } = JSON.parse(hook.hookSpecificOutput.additionalContext.split('\n')[1])
  const transport = managedTransport(env)
  const client = new Client({ name: 'follow-edits-test', version: '1' })
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: { ...args, requestId } })
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
    return result.structuredContent as Record<string, unknown>
  }
  const edit = (photoId: string, exposureEv: number) =>
    call('irodori_update_edits', { photoId, expectedRevision: 0, patch: { exposureEv } })
  const filename = page.getByTestId('preview-filename')
  const terminal = page.getByRole('textbox', { name: 'Codex terminal' })
  try {
    await client.connect(transport)
    await terminal.focus()
    await call('irodori_get_edits', { photoId: a.id })
    await expect(filename).toHaveText(b.filename)
    await edit(a.id, 0.5)
    await expect(filename).toHaveText(a.filename)
    await expect(page.getByTestId('main-preview')).toHaveAttribute('aria-label', a.filename)
    await expect(page.getByTestId(`photo-card-${a.id}`)).toHaveAttribute('aria-current', 'true')
    await expect(terminal).toBeFocused()
    expect(await call('irodori_get_editor_context')).toMatchObject({
      active: { photoId: b.id },
      selectionTotal: 2,
      requestId,
    })

    await follow.press('Space')
    await expect(follow).not.toBeChecked()
    await edit(b.id, -0.5)
    const copied = await call('irodori_copy_edits', { photoId: a.id })
    const prepared = await call('irodori_prepare_paste_edits', {
      pasteRequest: { clipboardId: copied.id, photoIds: [b.id], groups: ['light'] },
    })
    await expect(filename).toHaveText(a.filename)
    await follow.press('Space')
    await activateButton(page.getByRole('button', { name: 'Close agent console' }))
    await call('irodori_start_paste_edits', { preparationId: prepared.id })
    await expect(filename).toHaveText(b.filename)
    await expect(page.getByRole('spinbutton', { name: 'Exposure value' })).toHaveValue('0.50')
    await expect(page.getByTestId('selection-count')).toHaveText('2 selected')

    await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready')
    await openInspectorTool(page, 'Crop')
    await activateButton(page.getByRole('button', { name: 'Crop and straighten', exact: true }))
    const cancel = page.getByRole('button', { name: 'Cancel crop', exact: true })
    await expect(cancel).toBeVisible()
    await call('irodori_undo_edit', { photoId: a.id, expectedRevision: 1 })
    await expect(filename).toHaveText(b.filename)
    await activateButton(cancel)
    await expect(cancel).toBeHidden()
    await call('irodori_redo_edit', { photoId: a.id, expectedRevision: 2 })
    await expect(filename).toHaveText(a.filename)
    await expect(page.getByTestId('selection-count')).toHaveText('2 selected')
  } finally {
    await client.close()
    await transport.close()
  }
})

test(
  'native terminal focus, paste, resize and minimum Console-open layout',
  foregroundTest('Native terminal focus and compositor presentation require a foreground window.'),
  async ({ irodori }, info) => {
    const { page } = irodori
    const { fixture } = await configure(irodori)
    const clipboardBefore = await irodori.app.evaluate(({ clipboard }) => clipboard.readText())
    try {
      const native = await irodori.app.browserWindow(page)
      await native.evaluate((window) => {
        window.show()
        window.focus()
      })
      await setEditorContentSize(irodori.app, page, 1100, 700)
      await expect(page.locator('.xterm-rows')).toContainText('SIZE 123x8')
      const terminalLine = page.locator('.xterm-rows').getByText(/^IRODORI TEST CODEX /)
      await expect(terminalLine).toBeVisible()
      const lineText = (await terminalLine.textContent())!
      const lineBox = (await terminalLine.boundingBox())!
      const cell = lineBox.width / lineText.length
      await irodori.app.evaluate(({ clipboard }) => clipboard.writeText('before selection'))
      await page.mouse.move(lineBox.x + cell * 0.1, lineBox.y + lineBox.height / 2)
      await page.mouse.down()
      await page.mouse.move(lineBox.x + cell * 12.1, lineBox.y + lineBox.height / 2, { steps: 6 })
      expect(await irodori.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
        'before selection',
      )
      await page.mouse.up()
      await expect
        .poll(() => irodori.app.evaluate(({ clipboard }) => clipboard.readText()))
        .toBe(lineText.slice(0, 12))
      const input = page.getByRole('textbox', { name: 'Codex terminal' })
      await input.focus()
      await irodori.app.evaluate(({ clipboard }) => clipboard.writeText('before copy shortcut'))
      await page.keyboard.press('Control+C')
      await expect
        .poll(() => irodori.app.evaluate(({ clipboard }) => clipboard.readText()))
        .toBe(lineText.slice(0, 12))
      await expect(page.locator('.xterm-rows')).not.toContainText('INTERRUPTED')
      await page.locator('.xterm-screen').click({ position: { x: 10, y: 60 } })
      await page.keyboard.press('Control+C')
      await expect(page.locator('.xterm-rows')).toContainText('INTERRUPTED')
      await expect(
        page.evaluate(() => window.irodori.copyAgentSelection('older-session', 'unaccepted')),
      ).rejects.toThrow('older session')
      expect(await irodori.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
        lineText.slice(0, 12),
      )
      await irodori.app.evaluate(({ shell }) => {
        const opened: string[] = []
        ;(globalThis as unknown as { agentSignInTestUrls: string[] }).agentSignInTestUrls = opened
        shell.openExternal = async (url) => {
          opened.push(url)
        }
      })
      await activateButton(page.getByRole('button', { name: 'Copy sign-in link', exact: true }))
      expect(await irodori.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(fixture.link)
      await activateButton(page.getByRole('button', { name: 'Open sign-in', exact: true }))
      await expect
        .poll(() =>
          irodori.app.evaluate(
            () =>
              (globalThis as unknown as { agentSignInTestUrls: string[] }).agentSignInTestUrls
                .length,
          ),
        )
        .toBe(1)
      // xterm receives pointer events on its screen above the rendered text spans.
      const signInText = await page
        .locator('.xterm-rows')
        .getByText('Sign in', { exact: true })
        .boundingBox()
      expect(signInText).not.toBeNull()
      await page.mouse.click(
        signInText!.x + signInText!.width / 2,
        signInText!.y + signInText!.height / 2,
      )
      await expect
        .poll(() =>
          irodori.app.evaluate(
            () => (globalThis as unknown as { agentSignInTestUrls: string[] }).agentSignInTestUrls,
          ),
        )
        .toEqual([fixture.link, fixture.link])
      await input.focus()
      await page.keyboard.type('brighten the photo')
      await page.keyboard.press('Enter')
      await expect(page.locator('.xterm-rows')).toContainText('INPUT')
      await irodori.app.evaluate(({ clipboard }) => clipboard.writeText('paste request'))
      await page.keyboard.press('Control+V')
      await page.keyboard.press('Enter')
      await expect(page.locator('.xterm-rows')).toContainText('paste request')
      const consoleBox = await page.getByTestId('console-panel').boundingBox()
      expect(consoleBox!.x).toBeGreaterThan(224)
      expect(consoleBox!.width).toBeGreaterThan(700)
      expect(consoleBox!.height).toBe(180)
      const header = page.getByTestId('console-panel').locator('header')
      await expect(header).toHaveCSS('height', '36px')
      expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({ path: info.outputPath('console-1100x700.png') })
      await page.keyboard.press('Shift+Tab')
      await expect(input).not.toBeFocused()
      const divider = page.getByRole('separator', { name: 'Resize agent console', exact: true })
      const edge = (await divider.boundingBox())!
      await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
      await page.mouse.down()
      await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 - 80, { steps: 5 })
      await page.mouse.up()
      await expect(page.getByTestId('console-panel')).toHaveCSS('height', '260px')
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
        true,
      )
      await page.screenshot({ path: info.outputPath('console-resized-1100x700.png') })
    } finally {
      await irodori.app.evaluate(
        ({ clipboard }, text) => clipboard.writeText(text),
        clipboardBefore,
      )
    }
  },
)

test('console divider drags, cancels, resizes by keyboard and restores height across workspace changes and restart', async ({
  irodori,
}) => {
  const { page } = irodori
  await importPhotos(irodori.app, page, ['tests/fixtures/photos/alpine-lake.jpg'], true, 'keyboard')
  const photoId = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
  const historyBefore = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
  await activateButton(page.getByTestId('console-toggle'))
  const divider = page.getByRole('separator', { name: 'Resize agent console', exact: true })
  const panel = page.getByTestId('console-panel')
  const initial = (await panel.boundingBox())!.height
  await divider.press('ArrowUp')
  await expect(panel).toHaveCSS('height', `${initial + 10}px`)
  const drag = async (delta: number, cancel = false) => {
    const box = (await divider.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - delta, { steps: 5 })
    if (cancel) await divider.press('Escape')
    await page.mouse.up()
  }
  await drag(80)
  const height = initial + 90
  await expect(panel).toHaveCSS('height', `${height}px`)
  await drag(50, true)
  await expect(panel).toHaveCSS('height', `${height}px`)
  expect(await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)).toEqual(
    historyBefore,
  )
  await activateButton(page.getByRole('button', { name: 'Close agent console' }))
  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  await activateButton(page.getByTestId('console-toggle'))
  await expect(panel).toHaveCSS('height', `${height}px`)
  const restarted = await irodori.restart()
  await expect(restarted.page.getByTestId('console-panel')).toHaveCSS('height', `${height}px`)
  const separator = restarted.page.getByRole('separator', {
    name: 'Resize agent console',
    exact: true,
  })
  await separator.press('Home')
  await expect(restarted.page.getByTestId('console-panel')).toHaveCSS('height', '120px')
  await separator.press('End')
  const maximum = await separator.getAttribute('aria-valuemax')
  await expect(restarted.page.getByTestId('console-panel')).toHaveCSS('height', `${maximum}px`)
  await separator.dispatchEvent('dblclick')
  await expect(restarted.page.getByTestId('console-panel')).toHaveCSS('height', `${initial}px`)
})

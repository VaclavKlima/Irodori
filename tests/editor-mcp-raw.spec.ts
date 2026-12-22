import { openInspectorTool } from './inspector.helpers'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { resolve } from 'node:path'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { foregroundTest } from './foreground'
import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

test(
  'ten seconds of frozen RAW edits, Depth and MCP mask reversals supersede work without losing history',
  foregroundTest('Observe real editor selection and detail after queued agent and manual input.'),
  async ({ irodori }, info) => {
    test.setTimeout(180000)
    const { app, page, userDataDir } = irodori
    await importPhotos(
      app,
      page,
      ['tests/fixtures/sony-zv1.ARW', 'tests/fixtures/photos/alpine-lake.jpg'],
      false,
    )
    const select = (name: string) =>
      page.getByRole('button', { name: `Select ${name}`, exact: true })
    await select('sony-zv1.ARW').click()
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    const photoId = await page.evaluate(
      async () =>
        (await window.irodori.listPhotos()).photos.find((p) => p.filename === 'sony-zv1.ARW')!.id,
    )
    const client = new Client({ name: 'irodori-frozen-raw', version: '1' })
    const id = randomUUID()
    const times: { kind: string; ms: number; revision: number }[] = []
    let revision = 0
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/editor-mcp.mjs')],
          env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: userDataDir },
        }),
      )
      const edit = async (kind: string, params: Record<string, unknown> = {}) => {
        const start = performance.now()
        const result = await client.callTool({
          name: `irodori_${kind}`,
          arguments: { photoId, expectedRevision: revision, ...params },
        })
        expect(result.isError, JSON.stringify(result.content).slice(0, 200)).not.toBe(true)
        const saved = await page.evaluate((id) => window.irodori.getEdits(id), photoId)
        times.push({ kind, ms: performance.now() - start, revision: saved.revision })
        expect(saved.revision).toBe(++revision)
      }
      await edit('mutate_masks', {
        maskMutation: {
          operations: [
            {
              kind: 'create',
              id,
              name: 'Gradient',
              gradient: { kind: 'linear', start: { x: 0.16, y: 0.2 }, end: { x: 0.62, y: 0.7 } },
            },
            { kind: 'update', id, texture: 12, light: { exposureEv: 0.2 } },
          ],
        },
      })
      const draft = await page.evaluate(
        async ({ photoId, revision }) =>
          window.irodori.openDepthBlur(photoId, revision, crypto.randomUUID()),
        { photoId, revision },
      )
      const start = performance.now()
      await page.evaluate(async (draft) => {
        let state = draft
        for (const [far, background] of [
          [28, 18],
          [36, 26],
          [28, 11],
        ]) {
          state = (
            await window.irodori.editDepthBlur(state, {
              kind: 'controls',
              controls: { ...state.controls, far, background },
            })
          ).draft!
        }
        await window.irodori.editDepthBlur(state, { kind: 'apply' })
      }, draft)
      revision++
      for (let i = 0; i < 20; i++) {
        const delay = start + i * 500 - performance.now()
        if (delay > 0) await wait(delay)
        if (i === 9) await select('alpine-lake.jpg').click()
        if (i === 11) await select('sony-zv1.ARW').click()
        if (i % 4 === 0)
          await edit('update_edits', {
            patch: {
              exposureEv: i % 8 ? -0.5 : 0.5,
              whiteBalance: { mode: 'custom', kelvin: 5100 + i * 10, tint: 4 },
            },
          })
        if (i % 4 === 1)
          await edit('mutate_masks', {
            maskMutation: { operations: [{ kind: 'update', id, texture: i % 8 === 1 ? -20 : 24 }] },
          })
        if (i % 4 === 2) await edit('undo_edit')
        if (i % 4 === 3) await edit('redo_edit')
      }
      const stale = await client.callTool({
        name: 'irodori_update_edits',
        arguments: { photoId, expectedRevision: 0, patch: { exposureEv: 4 } },
      })
      expect(stale.isError).toBe(true)
      const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
      expect(history.revision).toBe(revision)
      expect(history.cursor).toBe(12)
      expect(history.settings.maskStack[0]).toMatchObject({ id, texture: -20 })
      const elapsed = performance.now() - start
      await expect(canvas).toHaveAttribute('data-presented-settings-revision', String(revision), {
        timeout: 60000,
      })
      await expect(canvas).toHaveAttribute('data-exposure', '0.5')
      await expect(canvas).toHaveAttribute('data-quality', 'normal')
      const nativeMs = performance.now() - start
      const field = page.getByRole('spinbutton', { name: 'Exposure value' })
      await openInspectorTool(page, 'Light')
      await field.fill('0.75')
      await field.press('Enter')
      await expect(canvas).toHaveAttribute('data-exposure', '0.75', { timeout: 60000 })
      const next = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
      expect(next.cursor).toBe(history.cursor + 1)
      expect(next.settings.maskStack).toEqual(history.settings.maskStack)
      info.annotations.push({
        type: 'mcp-chain',
        description: JSON.stringify({ times, elapsed, nativeMs }),
      })
      const restarted = await irodori.restart()
      expect(
        await restarted.page.evaluate((id) => window.irodori.getEditHistory(id), photoId),
      ).toEqual(next)
    } finally {
      await client.close()
    }
  },
)

test('RAW editing MCP combines white balance, lens and light history, statistics and automatic scene rendering', async ({
  irodori,
}) => {
  test.setTimeout(90000)
  await importPhotos(irodori.app, irodori.page, ['tests/fixtures/sony-zv1.ARW'])
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('scripts/editor-mcp.mjs')],
    env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: irodori.userDataDir },
  })
  const client = new Client({ name: 'irodori-editor-raw-test', version: '1' })
  try {
    await client.connect(transport)
    const call = async (name: string, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      expect(result.isError).not.toBe(true)
      return result.structuredContent as Record<string, unknown>
    }
    const photos = await call('irodori_list_photos'),
      photoId = (photos.photos as { id: string }[])[0].id
    const patch = {
      shadows: 65,
      whites: -35,
      blacks: 20,
      exposureEv: 1.25,
      contrast: 37,
      highlights: -65,
      whiteBalance: { mode: 'custom', kelvin: 7000, tint: 15 },
      lens: { distortion: false },
    }
    expect(
      await call('irodori_update_edits', { photoId, expectedRevision: 0, patch }),
    ).toMatchObject({
      revision: 1,
      settings: patch,
    })
    for (const [label, value] of [
      ['Temperature', '7000'],
      ['Tint', '15'],
      ['Highlights', '-65'],
    ]) {
      await openInspectorTool(
        irodori.page,
        ['Temperature', 'Tint'].includes(label) ? 'Color' : 'Light',
      )
      await expect(irodori.page.getByRole('spinbutton', { name: `${label} value` })).toHaveValue(
        value,
      )
    }
    await expect(irodori.page.getByTestId('lens-corrections')).toBeHidden()
    await expect(irodori.page.getByTestId('lens-corrections')).toHaveAttribute('data-revision', '1')
    await openInspectorTool(irodori.page, 'Lens corrections')
    await expect(
      irodori.page.getByRole('checkbox', { name: 'Distortion', exact: true }),
    ).not.toBeChecked()
    const history = await call('irodori_get_edit_history', { photoId })
    expect(history).toMatchObject({
      cursor: 1,
      snapshots: [{ settings: { exposureEv: 0 } }, { settings: patch }],
    })
    await expect
      .poll(
        async () => {
          const result = await client.callTool({
            name: 'irodori_get_photo_statistics',
            arguments: { photoId, expectedRevision: 1 },
          })
          return result.isError ? null : result.structuredContent
        },
        { timeout: 60000 },
      )
      .toMatchObject({ photoId, revision: 1, colorSpace: 'srgb', dynamicRange: 'sdr' })
    await irodori.page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(irodori.page.getByRole('spinbutton', { name: 'Exposure value' })).toHaveValue(
      '0.00',
    )
    await expect(
      irodori.page.getByRole('checkbox', { name: 'Distortion', exact: true }),
    ).toBeChecked()
    expect(await call('irodori_redo_edit', { photoId, expectedRevision: 2 })).toMatchObject({
      revision: 3,
      settings: patch,
    })
    expect(await call('irodori_undo_edit', { photoId, expectedRevision: 3 })).toMatchObject({
      revision: 4,
      settings: { processing: 'hdr-v1', exposureEv: 0 },
    })
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'irodori_upgrade_photo_processing',
    )
  } finally {
    await client.close()
    await transport.close()
  }
})

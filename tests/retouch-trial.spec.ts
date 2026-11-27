import { expect, test } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured fixture argument.
test('a blind MCP session fences sources, revision, native review, Protect and both rendered proposals', async ({}, info) => {
  const dir = info.outputPath('trial')
  await mkdir(dir, { recursive: true })
  const width = 64,
    height = 48
  const source = Buffer.alloc(width * height * 3),
    coverage = Buffer.alloc(width * height),
    protect = Buffer.alloc(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      source.fill((y >= 12 && y < 19) || (y >= 27 && y < 33) ? 202 : 46, i * 3, i * 3 + 3)
      if (x >= 20 && x < 44 && y >= 7 && y < 40) coverage[i] = 255
      if (x === 32 && y >= 14 && y <= 31) protect[i] = 255
    }
  const fill = Buffer.from(source)
  for (let i = 0; i < coverage.length; i++)
    if (coverage[i] && !protect[i]) fill.fill(98, i * 3, i * 3 + 3)
  const emit = (path: string, data: Buffer) =>
    sharp(data, { raw: { width, height, channels: 3 } })
      .png()
      .toFile(join(dir, path))
  const manifest = join(dir, 'case.json'),
    owner = join(dir, 'request.json'),
    requestId = randomUUID()
  const digest = {
    source: hash(source),
    fill: hash(fill),
    coverage: hash(coverage),
    protect: hash(protect),
  }
  const revision = hash(JSON.stringify(['chart', width, height, digest]))
  await Promise.all([
    emit('original.png', source),
    emit('saved.png', fill),
    writeFile(join(dir, 'coverage.r8'), coverage),
    writeFile(join(dir, 'protect.r8'), protect),
    writeFile(
      manifest,
      JSON.stringify({
        photo: 'chart',
        source: 'original.png',
        fill: 'saved.png',
        coverage: 'coverage.r8',
        protect: 'protect.r8',
        detail: [14, 6, 36, 36],
        task: 'Restore interrupted paint.',
      }),
    ),
    writeFile(join(dir, 'binding.json'), JSON.stringify({ session: requestId, revision })),
    writeFile(owner, JSON.stringify({ sessionId: randomUUID(), turnId: randomUUID(), requestId })),
  ])
  const client = new Client({ name: 'trial-test', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('scripts/research/retouch-trial/mcp.mjs'), manifest, dir, owner],
      }),
    )
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names).toEqual(
      ['context', 'inspect', 'preview', 'verdict'].map((t) => 'irodori_trial_' + t),
    )
    const call = (op: string, args: Record<string, unknown>) =>
      client.callTool({ name: 'irodori_trial_' + op, arguments: { requestId, ...args } })
    expect((await call('context', { requestId: 'different' })).isError).toBe(true)
    const context = await call('context', {})
    const parts = context.content as { type: string; text?: string }[]
    expect(parts.filter((v) => v.type === 'image')).toHaveLength(3)
    const { frame } = JSON.parse(parts[0].text!)
    expect((await call('inspect', { frame: 'old', version: 'source', scale: 'fit' })).isError).toBe(
      true,
    )
    expect((await call('inspect', { frame, version: 'refined', scale: 'fit' })).isError).toBe(true)
    const inspect = (version: string, box?: number[]) =>
      call('inspect', { frame, version, scale: 'native', ...(box ? { box } : {}) })
    const regions = [
      {
        target: [
          [16, 6],
          [48, 6],
          [48, 40],
          [16, 40],
        ],
        donor: [1, 1, 12, 45],
        bands: [
          { top: [5, 12, 56, 12], bottom: [5, 19, 56, 19] },
          { top: [5, 27, 56, 27], bottom: [5, 33, 56, 33] },
        ],
      },
    ]
    const proposal = { frame, regions, parent: 'saved', reason: 'Follow the intact ends.' }
    const observations = {
      seam: 'Inspect both joins.',
      brokenLine: 'Edges meet.',
      repeatedTexture: 'None visible.',
      subjectFragment: 'None visible.',
    }
    expect((await call('preview', proposal)).isError).toBe(true)
    expect((await inspect('source')).isError).toBeFalsy()
    expect((await inspect('saved')).isError).toBeFalsy()
    const dirty = await call('preview', {
      ...proposal,
      regions: [{ ...regions[0], donor: [23, 8, 12, 20] }],
    })
    expect(JSON.stringify(dirty.content)).toContain('Donor rectangle crosses repair')
    expect((await call('preview', proposal)).isError).toBeFalsy()
    const bytes = await sharp(join(dir, 'p1.png')).removeAlpha().raw().toBuffer()
    for (let i = 0; i < coverage.length; i++)
      if (!coverage[i] || protect[i])
        expect(bytes.subarray(i * 3, i * 3 + 3)).toEqual(source.subarray(i * 3, i * 3 + 3))
    expect(bytes[(15 * width + 27) * 3]).toBe(202)
    expect(bytes[(23 * width + 27) * 3]).toBe(46)
    expect(bytes[(8 * width + 27) * 3]).toBe(98)
    const decision = {
      frame,
      judged: 'p1',
      choice: 'p1',
      reason: 'Restored both bands.',
      observations,
    }
    expect((await inspect('p1', [0, 0, 8, 8])).isError).toBeFalsy()
    expect((await call('verdict', decision)).isError).toBe(true)
    expect((await inspect('p1')).isError).toBeFalsy()
    expect((await call('preview', { ...proposal, parent: 'p1', observations })).isError).toBeFalsy()
    expect((await call('preview', { ...proposal, parent: 'p1', observations })).isError).toBe(true)
    expect((await inspect('p2')).isError).toBeFalsy()
    expect((await call('verdict', decision)).isError).toBeFalsy()
    expect(JSON.parse(await readFile(join(dir, 'agent-verdict.json'), 'utf8')).attempts).toEqual([
      'p1',
      'p2',
    ])
    expect((await call('context', {})).isError).toBe(true)
  } finally {
    await client.close()
  }
})

// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured fixture argument.
test('one fixed signed profile preserves a sloped fading stripe, native review and Protect', async ({}, info) => {
  const dir = info.outputPath('marking')
  await mkdir(dir, { recursive: true })
  const width = 104,
    height = 64,
    center = (x: number) => 20 + x / 8
  const source = Buffer.alloc(width * height * 3),
    fill = Buffer.alloc(source.length)
  const coverage = Buffer.alloc(width * height),
    protect = Buffer.alloc(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x,
        selected = x >= 31 && x <= 74 && y >= 10 && y <= 53
      const color = Math.round(
        80 + Math.max(0, 1 - Math.abs(y - center(x)) / 5) * (60 - 0.8 * (x - 24)),
      )
      coverage[i] = selected ? 255 : 0
      protect[i] = selected && x === 51 ? 255 : selected && x === 50 ? 128 : 0
      source.fill(selected ? 15 : color, 3 * i, 3 * i + 3)
      const saved = selected && protect[i] !== 255 ? (y >= 47 ? 170 : 80) : source[3 * i]
      fill.fill(saved, 3 * i, 3 * i + 3)
    }
  const spec = {
    photo: 'sloped stripe',
    source: 'source.png',
    fill: 'saved.png',
    coverage: 'coverage.r8',
    protect: 'protect.r8',
    detail: [20, 10, 66, 38],
    task: 'Inspect the stripe.',
    marking: { left: [24, center(24), 5], right: [80, center(80), 5] },
  }
  const owner = randomUUID(),
    manifest = join(dir, 'case.json'),
    request = join(dir, 'request.json')
  const hashes = {
    source: hash(source),
    fill: hash(fill),
    coverage: hash(coverage),
    protect: hash(protect),
  }
  const revision = hash(JSON.stringify([spec.photo, width, height, hashes]))
  const renderer = hash(await readFile('scripts/research/retouch-trial/marking.mjs'))
  const marking = {
    renderer,
    recipe: hash(JSON.stringify([revision, spec.marking, spec.detail, spec.task, renderer])),
  }
  const png = (data: Buffer, file: string) =>
    sharp(data, { raw: { width, height, channels: 3 } })
      .png()
      .toFile(join(dir, file))
  await Promise.all([
    png(source, 'source.png'),
    png(fill, 'saved.png'),
    writeFile(join(dir, 'coverage.r8'), coverage),
    writeFile(join(dir, 'protect.r8'), protect),
    writeFile(manifest, JSON.stringify(spec)),
    writeFile(join(dir, 'binding.json'), JSON.stringify({ session: owner, revision, marking })),
    writeFile(
      request,
      JSON.stringify({ sessionId: randomUUID(), turnId: randomUUID(), requestId: owner }),
    ),
  ])
  const client = new Client({ name: 'marking-test', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('scripts/research/retouch-trial/mcp.mjs'), manifest, dir, request],
      }),
    )
    const call = (op: string, args: Record<string, unknown>) =>
      client.callTool({ name: 'irodori_trial_' + op, arguments: { requestId: owner, ...args } })
    const context = await call('context', {})
    const { frame } = JSON.parse((context.content as { text: string }[])[0].text)
    const inspect = (version: string, box = spec.detail) =>
      call('inspect', { frame, version, scale: 'native', box })
    const proposal = { frame, parent: 'saved', reason: 'Compare the signed stripe profiles.' }
    await inspect('source', [30, 20, 10, 10])
    await inspect('saved')
    expect((await call('preview', proposal)).isError).toBe(true)
    await inspect('source')
    expect((await call('preview', { ...proposal, regions: [] })).isError).toBe(true)
    expect((await call('preview', proposal)).isError).toBeFalsy()
    expect((await call('preview', { ...proposal, parent: 'p1' })).isError).toBe(true)
    const result = await sharp(join(dir, 'p1.png')).raw().toBuffer()
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (!coverage[i] || protect[i] === 255 || Math.abs(y - center(x)) > 10)
          if (!result.subarray(i * 3, i * 3 + 3).equals(fill.subarray(i * 3, i * 3 + 3)))
            throw Error('Escaped the selected stripe at ' + [x, y])
      }
    const value = (x: number, offset = 0) =>
      result[(Math.round(center(x) + offset) * width + x) * 3]
    expect(value(36)).toBeGreaterThan(value(56) + 8)
    expect(value(56)).toBeGreaterThan(value(72) + 6)
    expect(value(50)).toBeLessThan(value(49) - 8)
    expect(value(51)).toBe(15)
    expect(value(40, 7)).toBe(80)
    const verdict = {
      frame,
      choice: 'p1',
      judged: 'p1',
      reason: 'Fades across the original slope.',
      observations: {
        seam: 'Even',
        repeatedTexture: 'None',
        brokenLine: 'Continuous',
        subjectFragment: 'Outside target',
      },
    }
    expect((await call('verdict', verdict)).isError).toBe(true)
    await inspect('p1')
    expect((await call('verdict', verdict)).isError).toBeFalsy()
    const receipt = JSON.parse(await readFile(join(dir, 'p1.json'), 'utf8'))
    expect(receipt.marking).toEqual(marking)
    expect(receipt.exact.protectedPixels).toBeGreaterThan(0)
  } finally {
    await client.close()
  }
})

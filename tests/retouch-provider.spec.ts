import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { assertCandidateHeader } from '../src/main/retouch/candidate'
import { decodeOpaqueCandidate } from '../src/main/retouch/candidate-worker'
import { CodexRetouchProvider, retouchGenerationAvailable } from '../src/main/retouch/provider'
import { installRetouchTestProvider } from './retouch-provider.helpers'

const approved = () =>
  sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: '#824444',
    },
  })
    .png()
    .toBuffer()

test('Retouch accepts square opaque decoded PNGs at adequate native resolution', async () => {
  const png = await approved()
  expect(() => assertCandidateHeader(png, 2, 2048)).not.toThrow()
  expect(() => assertCandidateHeader(png, 3, 2048)).toThrow('native square')
  expect(() => assertCandidateHeader(png.subarray(0, png.length - 1), 2, 2048)).toThrow(
    'incomplete',
  )
  await expect(decodeOpaqueCandidate(png)).resolves.toBeUndefined()
  const transparent = await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 4,
      background: { r: 255, g: 240, b: 32, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer()
  await expect(decodeOpaqueCandidate(transparent)).rejects.toThrow('transparent')
})

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

test.describe('short-lived Codex Retouch provider', () => {
  test.skip(!retouchGenerationAvailable(true), 'Requires Apple Silicon or Linux x64')

  for (const [mode, version] of [
    ['valid', '0.170.0'],
    ['valid', '0.171.0'],
    ['valid', '0.179.12'],
    ['invalid'],
    ['bad-config', '0.171.0'],
    ['foreign-endpoint', '0.172.0'],
    ['cancel'],
  ] as const) {
    test(version ? `${mode} on ${version}` : mode, async () => {
      const profile = await realpath(await mkdtemp(join(tmpdir(), 'irodori-retouch-test-')))
      try {
        const { executable, log, candidate } = await installRetouchTestProvider(
          profile,
          mode,
          version,
        )
        const context = await approved()
        const provider = new CodexRetouchProvider(
          profile,
          () => executable,
          async (png) => {
            await decodeOpaqueCandidate(Buffer.from(png))
          },
          true,
        )
        const abort = new AbortController()
        const input = { context, guide: context, side: 2, instruction: 'Remove this object.' }
        const job = provider.generate(input, abort.signal)
        if (mode === 'valid') {
          const result = await job
          expect(result.sha256).toBe(sha(candidate))
        } else if (mode === 'cancel') {
          await expect
            .poll(async () => await readFile(log, 'utf8').catch(() => ''))
            .toContain('turn/start')
          await expect(provider.generate(input, new AbortController().signal)).rejects.toThrow(
            'already running',
          )
          abort.abort(new Error('Cancelled by reviewer'))
          await expect(job).rejects.toThrow('Cancelled by reviewer')
          expect(await readFile(log, 'utf8')).toContain('late-candidate')
        } else if (mode === 'bad-config' || mode === 'foreign-endpoint') {
          await expect(job).rejects.toMatchObject({ code: 'unavailable' })
          const calls = await readFile(log, 'utf8')
          expect(calls).not.toContain('account/read')
          expect(calls).not.toContain('turn/start')
        } else {
          await expect(job).rejects.toMatchObject({ code: 'failed' })
        }
        expect(await readdir(join(profile, 'agent', 'retouch-jobs'))).toEqual([])
        const workspace = join(profile, 'agent', 'retouch-jobs', 'job-AB1234', 'workspace')
        await mkdir(workspace, { recursive: true })
        await writeFile(join(workspace, 'guide.png'), context)
        await chmod(workspace, 0o500)
        await provider.open()
        expect(await readdir(join(profile, 'agent', 'retouch-jobs'))).toEqual([])
      } finally {
        await rm(profile, { recursive: true, force: true })
      }
    })
  }

  for (const version of ['0.169.9', '0.180.0', '0.171.0-alpha.1']) {
    test(`refuses unsupported Codex ${version} before starting App Server`, async () => {
      const profile = await realpath(await mkdtemp(join(tmpdir(), 'irodori-retouch-test-')))
      try {
        const { executable, log } = await installRetouchTestProvider(profile, 'valid', version)
        const provider = new CodexRetouchProvider(profile, () => executable, undefined, true)
        const context = await approved()
        await expect(
          provider.generate(
            { context, guide: context, side: 2, instruction: 'Remove this object.' },
            new AbortController().signal,
          ),
        ).rejects.toMatchObject({
          code: 'unavailable',
          message: expect.stringContaining('0.170.x–0.179.x'),
        })
        await expect(readFile(log)).rejects.toMatchObject({ code: 'ENOENT' })
        expect(await readdir(join(profile, 'agent', 'retouch-jobs'))).toEqual([])
      } finally {
        await rm(profile, { recursive: true, force: true })
      }
    })
  }
})

test('texture analysis restricts the native views and permits one reviewed correction', async () => {
  const { createTextureAnalysis } = await import('../src/main/retouch/texture-analysis')
  const seen: string[] = []
  const session = createTextureAnalysis(
    1200,
    800,
    { x: 520, y: 320, size: 128 },
    async (view, box) => {
      seen.push(view + ' ' + (box ?? 'fit'))
      return { png: new Uint8Array([1]), changed: true }
    },
    async () => {},
  )
  const suggestion = {
    target: [
      [540, 330],
      [630, 330],
      [630, 420],
      [540, 420],
    ],
    donor: [20, 30, 80, 90],
    slope: 0.2,
  }
  await expect(session.call('texture_preview', suggestion)).rejects.toThrow('context')
  await session.call('texture_context', {})
  for (const view of ['original', 'fill'])
    await session.call('texture_inspect', { view, box: [520, 320, 128, 128] })
  await session.call('texture_inspect', { view: 'original', box: suggestion.donor })
  await expect(
    session.call('texture_inspect', { view: 'original', box: [0, 0, 901, 200] }),
  ).rejects.toThrow('900')
  await session.call('texture_preview', suggestion)
  await expect(session.call('texture_preview', suggestion)).rejects.toThrow('inspecting')
  const keep = { choice: 'refined', reason: 'The water matches.' }
  await expect(session.call('texture_finish', keep)).rejects.toThrow('reviewed')
  await session.call('texture_inspect', { view: 'refined', box: [540, 330, 90, 90] })
  await session.call('texture_preview', { ...suggestion, slope: 0 })
  await session.call('texture_inspect', { view: 'refined', box: [540, 330, 90, 90] })
  await expect(session.call('texture_preview', suggestion)).rejects.toThrow('One correction')
  await session.call('texture_finish', keep)
  expect(session.result()).toEqual({ available: true, message: keep.reason })
  expect(seen).toContain('original 20,30,80,90')
  await expect(session.call('texture_context', {})).rejects.toThrow('ended')

  const decline = createTextureAnalysis(
    1200,
    800,
    { x: 520, y: 320, size: 128 },
    async () => ({ png: new Uint8Array([1]) }),
    async () => {},
  )
  await decline.call('texture_context', {})
  await decline.call('texture_finish', { choice: 'fill', reason: 'No clean water at this scale.' })
  expect(decline.result().available).toBe(false)
})

test('native donor sampling honors frozen removal and feathered Protect beyond the context square', async () => {
  const { sampleTexture } = await import('../src/main/retouch/texture-worker')
  const dir = test.info().outputPath('native-donor')
  await mkdir(dir, { recursive: true })
  const width = 96,
    height = 64,
    bounds = { x: 44, y: 20, size: 20 },
    path = join(dir, 'working.f32')
  const source = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) source.set([0.25, 0.5, 0.75, 1], i * 4)
  await writeFile(path, Buffer.from(source.buffer))
  const plane = async (x: number, y: number, v: number) => {
    const bytes = Buffer.alloc(width * height)
    bytes[y * width + x] = v
    return (
      await sharp(bytes, { raw: { width, height, channels: 1 } })
        .toColourspace('b-w')
        .png()
        .toBuffer()
    ).toString('base64')
  }
  const clean = await plane(0, 0, 0),
    marked = await plane(6, 7, 1)
  const job: import('../src/main/retouch/crop-contract').TextureSampleJob = {
    kind: 'texture-sample',
    sourcePath: path,
    width,
    height,
    bounds,
    masks: { target: [clean], protect: [] },
    coverage: Buffer.alloc(400, 255).toString('base64'),
    suggestion: {
      target: [
        [47, 20],
        [60, 20],
        [60, 37],
        [47, 37],
      ],
      donor: [4, 5, 14, 12],
      slope: 0.1,
    },
  }
  const native = await sampleTexture(job)
  expect(Buffer.from(native.pixels, 'base64').length).toBe(14 * 12 * 4)
  for (const masks of [
    { target: [marked], protect: [] },
    { target: [clean], protect: [clean, marked] },
  ])
    await expect(sampleTexture({ ...job, masks })).rejects.toThrow('source rectangle crosses')
  await expect(
    sampleTexture({ ...job, coverage: Buffer.alloc(400).toString('base64') }),
  ).rejects.toThrow('no editable')
})

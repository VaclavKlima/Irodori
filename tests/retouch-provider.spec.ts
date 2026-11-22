import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { assertCandidateHeader } from '../src/main/retouch/candidate'
import { decodeOpaqueCandidate } from '../src/main/retouch/candidate-worker'
import { CodexRetouchProvider } from '../src/main/retouch/provider'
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
  test.skip(
    process.platform !== 'darwin' || process.arch !== 'arm64',
    'Generation is enabled on Apple Silicon only',
  )

  for (const [mode, version] of [
    ['valid', '0.170.0'],
    ['valid', '0.171.0'],
    ['valid', '0.179.12'],
    ['invalid'],
    ['bad-config', '0.171.0'],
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
        } else if (mode === 'bad-config') {
          await expect(job).rejects.toMatchObject({ code: 'unavailable' })
          expect(await readFile(log, 'utf8')).not.toContain('turn/start')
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
        const provider = new CodexRetouchProvider(profile, () => executable)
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

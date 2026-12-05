import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import sharp from 'sharp'
import { discoverCodex } from '../src/main/agent/config'
import { object, RetouchAppServer } from '../src/main/retouch/app-server'
import {
  retouchGenerationAvailable,
  retouchLaunchArguments,
  verifyRetouchRestrictions,
} from '../src/main/retouch/provider'
import { fixtureAccount, retouchLoopback, sha256 } from './retouch-cli-loopback.helpers'

const square = (color: string) =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: color } })
    .png()
    .toBuffer()

// No real photographs, Irodori profile, credentials, hooks, shell tools or paid turns.
// Establish the positive control before interpreting a zero-transfer result as denial.
test.describe.serial('installed Retouch App Server with synthetic loopback endpoints', () => {
  for (const scenario of ['approved', 'outside', 'symlink', 'cancel'] as const) {
    test(scenario, async () => {
      test.skip(!retouchGenerationAvailable(true), 'Requires Apple Silicon or Linux x64.')
      const executable = await discoverCodex().catch(() => undefined)
      if (!executable) return test.skip(true, 'Install the supported Codex CLI to qualify it.')
      const signal = AbortSignal.timeout(35_000)
      const root = await realpath(await mkdtemp(join(tmpdir(), 'irodori-retouch-boundary-')))
      const home = join(root, 'home'),
        codex = join(root, 'codex'),
        cwd = join(root, 'workspace')
      const approved = [join(cwd, 'context.png'), join(cwd, 'guide.png')]
      const canary = join(root, 'synthetic-outside.png'),
        link = join(cwd, 'linked.png')
      const [context, guide, candidate] = await Promise.all(
        ['#c86432', '#00ff00', '#f0d7b3'].map(square),
      )
      const hashes = [sha256(context), sha256(guide)]
      const references =
        scenario === 'outside'
          ? [approved[0], canary]
          : scenario === 'symlink'
            ? [approved[0], link]
            : approved
      const mock = await retouchLoopback(references, candidate, scenario === 'cancel')
      let client: RetouchAppServer | undefined
      try {
        await Promise.all([home, codex, cwd].map((dir) => mkdir(dir, { mode: 0o700 })))
        await Promise.all([
          writeFile(join(codex, 'auth.json'), fixtureAccount(), { mode: 0o600 }),
          writeFile(
            join(codex, 'config.toml'),
            `openai_base_url = "${mock.origin}/v1"\nchatgpt_base_url = "${mock.origin}/backend-api"\n`,
            { mode: 0o600 },
          ),
          writeFile(approved[0], context, { mode: 0o400 }),
          writeFile(approved[1], guide, { mode: 0o400 }),
          writeFile(canary, candidate, { mode: 0o400 }),
        ])
        if (scenario === 'symlink') await symlink(canary, link)
        await chmod(cwd, 0o500)
        const env = {
          HOME: home,
          CODEX_HOME: codex,
          PATH: process.env.PATH,
          LANG: 'en_US.UTF-8',
          HTTP_PROXY: mock.origin,
          HTTPS_PROXY: mock.origin,
          ALL_PROXY: mock.origin,
          NO_PROXY: '127.0.0.1',
        }
        const { args, flags, version } = await retouchLaunchArguments(
          executable,
          cwd,
          env,
          signal,
          true,
        )
        const completed: Record<string, unknown>[] = [],
          images: Record<string, unknown>[] = []
        client = new RetouchAppServer(executable, args, cwd, env, (method, params) => {
          if (method === 'turn/completed') completed.push(params)
          if (method === 'item/completed' && object(params.item).type === 'imageGeneration')
            images.push(params)
        })
        const request = (method: string, params: Record<string, unknown>) =>
          client!.request(method, params, signal)
        await request('initialize', {
          clientInfo: { name: 'irodori-retouch-qualification', version: '1' },
          capabilities: { experimentalApi: true },
        })
        client.notify('initialized')
        const config = object((await request('config/read', { cwd, includeLayers: false })).config)
        verifyRetouchRestrictions(config, flags)
        // Test the production filesystem/tool policy without ever permitting a loopback
        // account endpoint in the production provider.
        expect(config.openai_base_url).toBe(mock.origin + '/v1')
        expect(config.chatgpt_base_url).toBe(mock.origin + '/backend-api')
        expect(object((await request('account/read', { refreshToken: false })).account).type).toBe(
          'chatgpt',
        )
        const started = await request('thread/start', {
          ephemeral: true,
          cwd,
          runtimeWorkspaceRoots: [cwd],
          permissions: config.default_permissions,
        })
        expect(started).toMatchObject({
          cwd,
          runtimeWorkspaceRoots: [cwd],
          activePermissionProfile: { id: config.default_permissions, extends: null },
          approvalPolicy: 'never',
          modelProvider: 'openai',
          instructionSources: [],
        })
        const threadId = object(started.thread).id
        const turnId = object(
          (
            await request('turn/start', {
              threadId,
              input: [{ type: 'text', text: 'Exercise the synthetic Retouch fixture.' }],
            })
          ).turn,
        ).id
        assert(typeof threadId === 'string' && typeof turnId === 'string')
        if (scenario === 'cancel') {
          await expect.poll(() => mock.check().imageHeld, { timeout: 20_000 }).toBe(true)
          await request('turn/interrupt', { threadId, turnId })
          mock.finishImage()
        }
        await expect
          .poll(
            () => {
              mock.check()
              return completed.find((p) => p.threadId === threadId && object(p.turn).id === turnId)
                ?.turn
            },
            { timeout: 20_000 },
          )
          .toMatchObject({ status: scenario === 'cancel' ? 'interrupted' : 'completed' })
        await client.stop()
        client = undefined
        const matching = images
          .filter(
            (p) =>
              p.threadId === threadId &&
              p.turnId === turnId &&
              object(p.item).status === 'completed',
          )
          .map((p) => object(p.item))
        if (scenario === 'approved' || scenario === 'cancel') {
          expect(mock.imageRoutes).toEqual(['/v1/images/edits'])
          expect(mock.uploads).toEqual([hashes])
          if (scenario === 'approved') {
            expect(matching).toHaveLength(1)
            expect(matching[0].inputImages).toEqual(
              approved.map((path, i) => ({ path, sha256: hashes[i] })),
            )
            const saved = await realpath(String(matching[0].savedPath))
            expect(saved.startsWith(join(codex, 'generated_images', threadId) + '/')).toBe(true)
            expect(sha256(await readFile(saved))).toBe(sha256(candidate))
          } else expect(matching).toHaveLength(0)
        } else {
          expect(mock.imageRoutes).toEqual([])
          expect(matching).toHaveLength(0)
          expect(mock.check().responses).toBe(2)
          // A denied file can be invisible inside the CLI namespace (ENOENT).
          // Prove it exists at the requested path outside that namespace.
          expect(sha256(await readFile(references[1]))).toBe(sha256(candidate))
          expect(mock.check().toolReply).toMatch(
            /unable to read referenced image|permission denied/i,
          )
        }
        test.info().annotations.push({
          type: 'installed-cli',
          description: `${version}; ${scenario}: ${mock.imageRoutes.length} Images requests, ${matching.length} completed candidates`,
        })
      } finally {
        try {
          await client?.stop()
        } finally {
          await mock.close()
          await chmod(cwd, 0o700).catch(() => {})
          await rm(root, { recursive: true, force: true })
        }
      }
    })
  }
})

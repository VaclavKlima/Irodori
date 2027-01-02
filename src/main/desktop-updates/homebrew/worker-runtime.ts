// The detached owner always derives these paths and its parent from the
// local installation. No command, prefix or trust key comes from the pipe.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { APP_NAME } from '../../../shared/app-identity'
import { maxDesktopFeedBytes } from '../discovery/releases'
import { supervisorRoot, verifyAdmissionProtocol } from './channel'
import { verifyBrewRefresh } from './feed'
import { readBrewFile, supervisorEnvironment } from './files'
import { brewQuarantine } from './installer'
import { brewCommand } from './owner'
import { brewAppDirectory, eligibleBrewVersion, tapDirectory, verifyBrewIdentity } from './proof'
import { prepareBrew } from './runtime'
import type { superviseBrew } from './supervisor'

declare const __IRODORI_INVENTORY__: string

type Runtime = Parameters<typeof superviseBrew>[0]

export function brewWorker(location: Pick<Runtime, 'home' | 'prefix' | 'key' | 'pid'>): Runtime {
  const { home, prefix, key } = location
  const root = supervisorRoot(join(home, 'Library/Application Support', APP_NAME))
  const inventory = async (args: string[], signal?: AbortSignal) => {
    const { stdout } = await promisify(execFile)(
      '/usr/bin/python3',
      ['-IB', '-c', __IRODORI_INVENTORY__, ...args],
      { cwd: root, env: supervisorEnvironment, timeout: 60_000, maxBuffer: 16_384, signal },
    )
    return stdout.trim()
  }
  return {
    ...location,
    async prepare(action, cache, signal) {
      const { env, recheck } = await prepareBrew(home, prefix, cache, signal, (...args) =>
        inventory(args, signal),
      )
      const expected = brewCommand(action, join(home, 'Applications', brewAppDirectory))
      const execute = async () => {
        // Expiring consent must not interrupt an upgrade already writing the cask.
        const command = promisify(execFile)(join(prefix, 'bin/brew'), expected, {
          cwd: root,
          env,
          signal: action === 'fetch' ? signal : undefined,
          timeout: 180_000,
          maxBuffer: 1024 * 1024,
        })
        command.child.stdin?.end()
        try {
          await command
          return true
        } catch (error) {
          if (command.child.exitCode === null) throw error
          return false
        }
      }
      return { recheck, execute }
    },
    async verifyBundle(path, build, discovery) {
      await brewQuarantine(path)
      const admission = await verifyAdmissionProtocol(root, path, key)
      if (!eligibleBrewVersion(discovery.installed) || !/^[a-f0-9]{64}$/.test(discovery.digest))
        throw Error('Invalid signed inventory request.')
      const tap = join(prefix, tapDirectory)
      const prior = await readBrewFile(
        join(tap, 'Identities', `${discovery.installed}.signed`),
        4096,
      )
      const source = verifyBrewIdentity(prior.bytes, discovery.installed, key)
      const refresh = await readBrewFile(
        join(tap, 'Upgrades', `${discovery.digest}.json`),
        maxDesktopFeedBytes,
        true,
      )
      const expected = verifyBrewRefresh(
        refresh.bytes,
        build,
        discovery,
        source,
        key,
        admission.hashes,
      )
      const installed = await inventory([path, '--installed'])
      if (
        installed !== expected.inventory ||
        !isDeepStrictEqual(admission.discovery, expected.config)
      )
        throw Error('Unexpected installed Homebrew inventory.')
    },
  }
}

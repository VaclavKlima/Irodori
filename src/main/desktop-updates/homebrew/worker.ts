// Standalone private build entry. Bundle this file and its imports outside
// both application trees with the reviewed worker Node and native companion.
import { realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { APP_NAME } from '../../../shared/app-identity'
import { supervisorRoot } from './channel'
import { brewLayout } from './layout'
import { superviseBrew } from './supervisor'
import { brewWorker } from './worker-runtime'

declare const __IRODORI_HOMEBREW_PUBLIC_KEY__: string

async function main() {
  const { home, prefix } = brewLayout()
  const root = supervisorRoot(join(home, 'Library/Application Support', APP_NAME))
  const operation =
    process.argv[2] === '--recover'
      ? 'recover'
      : process.argv[2] === '--cleanup'
        ? 'cleanup'
        : 'editor'
  if (
    process.argv.length !== (operation === 'editor' ? 2 : 3) ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    userInfo().uid <= 0 ||
    process.cwd() !== root ||
    process.execPath !== join(root, 'node') ||
    (await realpath(process.argv[1])) !== join(root, 'owner.mjs')
  )
    throw Error('Unsupported Homebrew supervisor environment.')
  process.umask(0o077)
  await superviseBrew(
    brewWorker({ home, prefix, key: __IRODORI_HOMEBREW_PUBLIC_KEY__, pid: process.ppid }),
    operation,
  )
}

main().catch(() => {
  console.error('Homebrew transaction stopped. Preserve the installation and recovery directory.')
  process.exitCode = 1
})

import { constants } from 'node:fs'
import { access, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'

// node-pty 1.1.0's Darwin prebuild contains a 0644 spawn-helper. Its native
// binding loads successfully, but posix_spawnp cannot start any terminal.
// Fix the installed host helper before it is copied into a desktop package.
async function prepareMacPty() {
  const root = join(await realpath(new URL('../', import.meta.url)), 'node_modules/node-pty')
  const helper = join(root, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper')
  let actual
  try {
    actual = await realpath(helper)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    // A source build removes its prebuild and produces its own executable.
    await access(join(root, 'build/Release/spawn-helper'), constants.X_OK)
    return
  }
  if (actual !== helper) throw new Error('Refusing to chmod a linked node-pty helper.')
  const file = await open(helper, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.nlink !== 1)
      throw new Error('Expected a regular npm-installed node-pty helper.')
    if ((info.mode & 0o7777) !== 0o755) await file.chmod(0o755)
  } finally {
    await file.close()
  }
}

if (process.platform === 'darwin') await prepareMacPty()

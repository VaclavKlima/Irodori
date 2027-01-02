// Test entry only. The real detached owner checks the signed offer, runs
// Homebrew and verifies the installed app. Never launch the quarantined ZIP.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { supervisorRoot } from '../src/main/desktop-updates/homebrew/files'
import { superviseBrew } from '../src/main/desktop-updates/homebrew/supervisor'
import { brewWorker } from '../src/main/desktop-updates/homebrew/worker-runtime'

process.umask(0o077)
const root = resolve('../../../../..')
assert.match(root, /\/irodori-supervisor-[A-Za-z0-9]{6}$/)
const home = join(root, 'home')
const prefix = join(root, 'prefix')
assert.equal(process.cwd(), supervisorRoot(join(home, 'Library/Application Support/Irodori')))
const { key, pid } = JSON.parse(readFileSync('case.json', 'utf8'))
const runtime = brewWorker({ home, prefix, key, pid })
const record = (event: string) => appendFileSync('events', `${event}\n`)

async function run() {
  if (process.argv[2] === '--recover') {
    // Refuse the launch before data access. Interrupt the second APFS
    // exchange so another owner must finish restoring the original receipt.
    const dispatch = createServer((client) => {
      record('denied')
      chmodSync(join(prefix, 'Caskroom'), 0o500)
      client.end('-1')
    })
    dispatch.listen('dispatch.sock')
    await once(dispatch, 'listening')
    try {
      await superviseBrew(runtime, 'recover')
    } finally {
      dispatch.close()
    }
    return
  }
  await superviseBrew(
    {
      ...runtime,
      async prepare(action, cache, signal) {
        const command = await runtime.prepare(action, cache, signal)
        return {
          recheck: command.recheck,
          async execute() {
            if (action === 'upgrade') {
              assert(existsSync('cask.running'))
              assert(existsSync('previous.app') && existsSync('previous.receipt'))
              assert.throws(() => process.kill(pid, 0))
            }
            const result = command.execute()
            record(action)
            const ok = await result
            record(`${action} ${ok ? 'passed' : 'failed'}`)
            return ok
          },
        }
      },
      async verifyBundle(...args) {
        await runtime.verifyBundle(...args)
        assert(!existsSync('cask.running'))
        // Lose the Rust watcher after the known writer exit, before dispatch.
        const stop = createConnection('interrupt.sock')
        await once(stop, 'close')
        record('interrupted')
      },
    },
    'editor',
  )
}

run()
  .then(() => record('done'))
  .catch((error) => {
    record(`stopped: ${error.message}`)
    process.exitCode = 1
  })

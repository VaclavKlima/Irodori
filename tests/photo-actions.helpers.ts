import type { ElectronApplication } from '@playwright/test'

export async function isolateTrash(app: ElectronApplication) {
  return app.evaluate(({ app, shell }) => {
    const fs = process.getBuiltinModule('fs')
    const path = process.getBuiltinModule('path')
    const destination = path.join(app.getPath('userData'), 'test-trash')
    fs.mkdirSync(destination, { recursive: true })
    shell.trashItem = async (source) => {
      await fs.promises.rename(source, path.join(destination, path.basename(source)))
    }
    return destination
  })
}

/** Hold the catalog worker's removal write and its following messages in their original order. */
export function holdCatalogRemoval(app: ElectronApplication, delayMs?: number) {
  return app.evaluateHandle((_electron, delayMs) => {
    const { Worker } = process.getBuiltinModule(
      'node:worker_threads',
    ) as typeof import('node:worker_threads')
    const original = Worker.prototype.postMessage
    let heldThreadId: number | undefined
    let calls = 0
    const queued: (() => void)[] = []
    const release = () => {
      heldThreadId = undefined
      for (const send of queued.splice(0)) send()
    }
    Worker.prototype.postMessage = function (message, transfer) {
      if (message?.command?.operation === 'removal.finish') {
        heldThreadId = this.threadId
        calls++
        if (delayMs) setTimeout(release, delayMs)
      }
      if (heldThreadId === this.threadId) queued.push(() => original.call(this, message, transfer))
      else original.call(this, message, transfer)
    }
    return { admitted: () => calls, release }
  }, delayMs ?? 0)
}

import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

// The image completion may include an inline base64 result as well as its saved path.
const maxLine = 24 * 1024 * 1024

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** One private stdio connection. The owner always reaps its process group. */
export class RetouchAppServer {
  private child
  private closed: Promise<void>
  private sequence = 0
  private failure?: Error
  private pending = new Map<number, (response?: Record<string, unknown>) => void>()

  constructor(
    executable: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    onNotice: (method: string, params: Record<string, unknown>) => void,
    onTool?: (params: Record<string, unknown>) => Promise<unknown>,
  ) {
    this.child = spawn(executable, args, {
      cwd,
      env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.closed = new Promise((resolve) => this.child.once('close', () => resolve()))
    this.child.on('error', () => this.fail('Codex App Server could not start.'))
    this.child.on('exit', () => this.fail('Codex App Server stopped.'))
    this.child.stdin.on('error', () => this.fail('The Codex connection closed.'))
    this.child.stderr.resume()
    let fragments: Buffer[] = []
    let length = 0
    this.child.stdout.on('data', (bytes: Buffer) => {
      if (this.failure) return
      try {
        for (let offset = 0; offset < bytes.length;) {
          const end = bytes.indexOf(10, offset)
          const fragment = bytes.subarray(offset, end === -1 ? bytes.length : end)
          length += fragment.length
          if (length > maxLine) {
            this.fail('Codex returned a Retouch protocol message exceeding 24 MiB.')
            this.kill('SIGKILL')
            return
          }
          fragments.push(fragment)
          if (end === -1) break
          const message = object(JSON.parse(Buffer.concat(fragments, length).toString('utf8')))
          fragments = []
          length = 0
          offset = end + 1
          const { id, method, params } = message
          if (typeof method === 'string') {
            if (id === undefined) onNotice(method, object(params))
            else if (method === 'item/tool/call' && onTool) {
              void onTool(object(params)).then(
                (result) => this.send({ id, result }),
                (error) =>
                  this.send({
                    id,
                    result: {
                      success: false,
                      contentItems: [
                        {
                          type: 'inputText',
                          text:
                            error instanceof Error
                              ? error.message
                              : 'Unavailable texture operation.',
                        },
                      ],
                    },
                  }),
              )
            } else {
              this.send({
                id,
                error: { code: -32601, message: 'Unavailable in an Irodori Retouch job' },
              })
            }
          } else if (typeof id === 'number') this.pending.get(id)?.(message)
        }
      } catch {
        this.fail('Codex sent an invalid Retouch response.')
        this.kill('SIGKILL')
      }
    })
  }

  private fail(message: string) {
    this.failure ??= new Error(message)
    for (const finish of this.pending.values()) finish()
  }

  private send(message: Record<string, unknown>) {
    if (!this.failure) this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  notify(method: string, params: Record<string, unknown> = {}) {
    this.send({ method, params })
  }

  request(method: string, params: Record<string, unknown>, signal: AbortSignal) {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      if (signal.aborted || this.failure) {
        reject(signal.reason ?? this.failure)
        return
      }
      const id = ++this.sequence
      const cleanup = () => {
        this.pending.delete(id)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        cleanup()
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      this.pending.set(id, (response) => {
        cleanup()
        if (!response || response.error) {
          reject(this.failure ?? rpcError(method, response?.error))
        } else resolve(object(response.result))
      })
      this.send({ id, method, params })
    })
  }

  stopped() {
    return this.closed.then(() => {
      throw this.failure ?? new Error('Codex App Server stopped.')
    })
  }

  private kill(signal: NodeJS.Signals) {
    if (this.child.pid === undefined) return
    try {
      process.kill(-this.child.pid, signal)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }

  async stop(turn?: { threadId: string; turnId: string }) {
    if (turn) {
      await this.request('turn/interrupt', turn, AbortSignal.timeout(500)).catch(() => {})
    }
    this.child.stdin.end()
    this.kill('SIGTERM')
    if (await Promise.race([this.closed.then(() => false), delay(650, true, { ref: false })])) {
      this.kill('SIGKILL')
    }
    await this.closed
    this.kill('SIGKILL')
  }
}

function rpcError(method: string, rpc: unknown) {
  const { message, code } = object(rpc)
  const authReason =
    typeof message === 'string' && method === 'account/read'
      ? /(?:already (?:been )?used|reus(?:ed|e)).*refresh|refresh.*(?:already (?:been )?used|reus(?:ed|e))/i.test(
          message,
        )
        ? ' Credential refresh was already used.'
        : /refresh|invalid_grant|token expired|unauthorized|\b401\b/i.test(message)
          ? ' Codex could not read or renew the ChatGPT sign-in.'
          : ''
      : ''
  return new Error(
    `Codex refused ${method}${typeof code === 'number' ? ` (${code})` : ''}.${authReason}`,
  )
}

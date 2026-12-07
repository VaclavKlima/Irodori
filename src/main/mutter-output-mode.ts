import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { CompositorOutputMode, DisplayCapabilities } from '../shared/hdr'

const service = 'org.gnome.Mutter.DisplayConfig'
const stateSignature = 'ua((ssss)a(siiddada{sv})a{sv})a(iiduba(ssss)a{sv})a{sv}'
const run = promisify(execFile)
type Monitor = DisplayCapabilities['monitor']
interface Output {
  label: string
  left: number
  top: number
  scale: number
  mode: CompositorOutputMode
}

export function usesMutterOutputModes(platform: string, ozone: string, desktop?: string) {
  return (
    platform === 'linux' &&
    ozone === 'wayland' &&
    !!desktop?.toUpperCase().split(':').includes('GNOME')
  )
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function property(props: unknown, key: string, type: string): unknown {
  const v = record(props) ? props[key] : undefined
  return record(v) && v.type === type ? v.data : undefined
}

/** Project one atomic GetCurrentState reply onto active, unmirrored logical outputs.
 * The native spec tuple is used only for the join; no EDID or serial is retained. */
export function parseMutterOutputs(reply: unknown): Output[] {
  if (!record(reply) || reply.type !== stateSignature || !Array.isArray(reply.data)) return []
  const [, physical, logical, properties] = reply.data
  if (!Array.isArray(physical) || !Array.isArray(logical)) return []
  // ScreenDetailed.left/top are logical coordinates. Never guess in physical layout mode.
  if (
    !record(properties) ||
    ('layout-mode' in properties && property(properties, 'layout-mode', 'u') !== 1)
  )
    return []
  const outputs: Output[] = []
  for (const entry of logical) {
    if (!Array.isArray(entry)) continue
    const [left, top, scale, , , specs] = entry
    if (
      !Number.isInteger(left) ||
      !Number.isInteger(top) ||
      !Number.isFinite(scale) ||
      scale <= 0 ||
      !Array.isArray(specs) ||
      specs.length !== 1
    )
      continue
    const spec = specs[0]
    if (!Array.isArray(spec) || spec.length !== 4 || !spec.every((v) => typeof v === 'string'))
      continue
    const matches = physical.filter(
      (m) =>
        Array.isArray(m) &&
        Array.isArray(m[0]) &&
        m[0].length === 4 &&
        spec.every((v, i) => m[0][i] === v),
    )
    if (matches.length !== 1) continue
    const props = matches[0][2]
    const label = property(props, 'display-name', 's'),
      color = property(props, 'color-mode', 'u')
    if (typeof label !== 'string' || !label) continue
    outputs.push({
      label,
      left,
      top,
      scale,
      mode: color === 1 ? 'hdr' : color === 0 || color === 2 ? 'sdr' : 'unknown',
    })
  }
  return outputs
}

async function readOutputs(signal: AbortSignal) {
  // Fixed read-only method on Bazzite's user bus. No shell, privilege prompt, service
  // activation or renderer-supplied argument. An unavailable tool/service fails closed.
  const { stdout } = await run(
    '/usr/bin/busctl',
    [
      '--user',
      '--json=short',
      '--auto-start=no',
      '--allow-interactive-authorization=no',
      '--timeout=2s',
      'call',
      service,
      '/org/gnome/Mutter/DisplayConfig',
      service,
      'GetCurrentState',
    ],
    { encoding: 'utf8', maxBuffer: 1024 * 1024, timeout: 2500, killSignal: 'SIGKILL', signal },
  )
  return parseMutterOutputs(JSON.parse(stdout))
}

export class MutterOutputModes {
  private outputs: Output[] = []
  private epoch = 0
  private pending?: Promise<void>
  private readonly controller = new AbortController()

  constructor(
    private readonly changed: () => void,
    private readonly read = readOutputs,
  ) {}

  /** currentScreen already selected the window's output. Only look up its compositor mode. */
  readonly forMonitor = (monitor: Monitor): CompositorOutputMode => {
    if (!monitor) return 'unknown'
    const matches = this.outputs.filter(
      (o) =>
        o.label === monitor.label &&
        o.left === monitor.left &&
        o.top === monitor.top &&
        Math.abs(o.scale - monitor.scale) < 0.0001,
    )
    return matches.length === 1 ? matches[0].mode : 'unknown'
  }

  readonly refresh = (): Promise<void> => {
    if (this.controller.signal.aborted) return Promise.resolve()
    this.epoch++
    return (this.pending ??= this.drain())
  }

  private async drain() {
    try {
      let reading: number
      do {
        reading = this.epoch
        const outputs = await this.read(this.controller.signal).catch(() => [])
        if (reading === this.epoch && !this.controller.signal.aborted) {
          this.outputs = outputs
          this.changed()
        }
      } while (reading !== this.epoch && !this.controller.signal.aborted)
    } finally {
      this.pending = undefined
    }
  }

  dispose() {
    this.controller.abort()
    this.outputs = []
  }
}

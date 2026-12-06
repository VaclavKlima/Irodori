import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PerformanceSample } from '../shared/status-bar'

interface ProcessReading {
  pid: number
  started: string
  cpuSeconds: number
  residentBytes: number
}

/** BSD and procps TIME are cumulative CPU, unlike %cpu which can be a lifetime average. */
export function ownedProcesses(table: string, root: number, sampler?: number): ProcessReading[] {
  const children = new Map<number, ProcessReading[]>()
  let main: ProcessReading | undefined
  for (const line of table.trim().split('\n')) {
    const [pidText, parentText, time, rss, ...started] = line.trim().split(/\s+/)
    const cpu = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time)
    if (!cpu || !/^\d+$/.test(rss) || !started.length)
      throw new Error('Process counters are unavailable.')
    const pid = Number(pidText)
    if (pid === sampler) continue
    const row = {
      pid,
      started: started.join(' '),
      cpuSeconds: (+cpu[1] || 0) * 86400 + (+cpu[2] || 0) * 3600 + +cpu[3] * 60 + +cpu[4],
      residentBytes: Number(rss) * 1024,
    }
    if (pid === root) main = row
    const parent = Number(parentText)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(row)
  }
  if (!main) throw new Error('Irodori process counters are unavailable.')
  const owned = [main]
  for (const row of owned) owned.push(...(children.get(row.pid) ?? []))
  return owned
}

async function readProcessTree() {
  if (process.platform !== 'darwin' && process.platform !== 'linux')
    throw new Error('Process-tree readings are not available on this platform.')
  // One bounded, shell-free snapshot. Never request command lines, usernames or paths.
  const command = promisify(execFile)('/bin/ps', ['-A', '-o', 'pid=,ppid=,time=,rss=,lstart='], {
    encoding: 'utf8',
    env: { LC_ALL: 'C' },
    timeout: 1500,
    maxBuffer: 2 * 1024 * 1024,
  })
  return ownedProcesses((await command).stdout, process.pid, command.child.pid)
}

/** Pull-only; no background monitor. Coalesce concurrent/repeated renderer requests. */
export class PerformanceSampler {
  private last?: { at: number; processes: ProcessReading[]; sample: PerformanceSample }
  private pending?: Promise<PerformanceSample>
  constructor(
    private read = readProcessTree,
    private now = () => performance.now(),
  ) {}

  sample(): Promise<PerformanceSample> {
    if (this.pending) return this.pending
    if (this.last && this.now() - this.last.at < 1000) return Promise.resolve(this.last.sample)
    this.pending = this.read()
      .then((processes) => {
        const at = this.now()
        const elapsed = this.last ? at - this.last.at : Infinity
        let cpuPercent: number | null = null
        if (this.last && elapsed > 0 && elapsed < 6000) {
          const previous = new Map(this.last.processes.map((row) => [row.pid, row]))
          let seconds = 0
          for (const row of processes) {
            const old = previous.get(row.pid)
            // A new child was spawned within this interval. A reused PID is not a continuous counter.
            if (!old) seconds += row.cpuSeconds
            else if (old.started === row.started)
              seconds += Math.max(0, row.cpuSeconds - old.cpuSeconds)
          }
          cpuPercent = (seconds * 100_000) / elapsed
        }
        const sample = {
          cpuPercent,
          residentBytes: processes.reduce((sum, row) => sum + row.residentBytes, 0),
          processCount: processes.length,
        }
        this.last = { at, processes, sample }
        return sample
      })
      .finally(() => {
        this.pending = undefined
      })
    return this.pending
  }
}

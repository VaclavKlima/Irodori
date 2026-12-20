import { expect } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

export const now = 1_800_000_000_000
export const expires = now + 600_000
const targets = {
  Bazzite: {
    platform: 'bazzite',
    arch: 'x64',
    runtime: 'fixture-glibc-2.42-glibcxx-3.4.34-cxxabi-1.3.15',
  },
  Future: { platform: 'future-win32', arch: 'x64', runtime: 'synthetic-only' },
}
type Model = keyof typeof targets
type Build = { version: number[]; tree: string[] }
type Ticket = {
  installation: string
  profile: string
  offer: string
  process: number
  attempt: string
}
type Launch = { ticket: Ticket; build: Build; grant: string }
type Event = Launch & { event: string; offer: string }
type Changes = Record<string, unknown>
type Entry = { path: string; kind: string; mode: number; text: string }
export const version = (patch: number) => [0, 3, patch]
export const slot = (patch: number) => `v${version(patch).join('.')}`
const hash = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const publicKey = (key: KeyObject) =>
  Buffer.from(key.export({ format: 'jwk' }).x!, 'base64url').toString('hex')
const write = (file: string, value: string, mode = 0o600) => writeFileSync(file, value, { mode })
const read = (file: string) => readFileSync(file, 'utf8')
const mkdir = (path: string) => mkdirSync(path, { mode: 0o700, recursive: true })
const metadataKey = generateKeyPairSync('ed25519')
const packageKey = generateKeyPairSync('ed25519')
const otherKey = generateKeyPairSync('ed25519')

export const metadataPin = metadataKey.publicKey
export function signMetadata(payload: Buffer, wrongKey = false) {
  const key = wrongKey ? otherKey : metadataKey
  return Buffer.concat([sign(null, payload, key.privateKey), payload])
}

let binary: string
export function buildHelper() {
  const output = resolve(process.env.IRODORI_VERIFICATION_DIR!, 'update-helper')
  execFileSync('cargo', [
    'build',
    '--quiet',
    '--locked',
    '--offline',
    '--manifest-path',
    'native/irodori-update-helper/Cargo.toml',
    '--target-dir',
    output,
  ])
  binary = join(output, 'debug', 'irodori-update-helper')
}

function session(root: string, operation: unknown, protocol = 1) {
  const child = spawn(binary, ['--fixture-v1'], { cwd: root, timeout: 15_000 })
  const events = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let errors = ''
  child.stderr.on('data', (data) => (errors += data))
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`)
  send({ version: protocol, operation })
  async function next(event: string): Promise<Event> {
    const line = await events.next()
    if (line.done) throw Error(`Missing ${event} (exit ${await closed}): ${errors}`)
    const value = JSON.parse(line.value)
    expect(value.event).toBe(event)
    return value
  }
  async function done(expected: string | number) {
    child.stdin.end()
    if (typeof expected === 'string') await next(expected)
    expect(await closed, errors).toBe(typeof expected === 'string' ? 0 : expected)
    expect((await events.next()).done).toBe(true)
    return errors
  }
  return { send, next, done, child, closed }
}

// Include directories, modes and every byte, not just expected package files.
function inventory(root: string) {
  const entries = readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()
  let bytes = 0
  const files = entries.map((name) => {
    const path = join(root, name)
    const info = lstatSync(path)
    if (info.isDirectory()) return [name, info.mode]
    expect(info.isFile()).toBe(true)
    bytes += info.size
    return [name, info.mode, info.size, hash(readFileSync(path))]
  })
  return { bytes, files }
}

export const action = (ticket: Ticket) => ({
  ticket,
  action: 'RestartAndUpdate',
  idle: true,
  warnings_shown: true,
  exclusive: true,
})
export const saved = (ticket: Ticket) => ({
  ticket,
  reason: 'Update',
  saved: true,
  retried: false,
  idle: true,
  drained: true,
})
export const healthy = ({ grant, ...launch }: Launch) => ({
  launch,
  grant,
  library_open: true,
  workspace_restored: true,
  helpers_ready: true,
})

const protectedFiles = [
  'portable/Irodori/editor',
  'downloads/pending.fixture',
  'photos/original',
  'photos/edits',
  'profile/settings',
  'profile/workspace',
  'backups/migration',
  'unrelated',
]

class Fixture {
  readonly temp = mkdtempSync(join(tmpdir(), 'irodori-update-'))
  readonly root = join(this.temp, 'managed')
  readonly sessions: ReturnType<typeof session>[] = []
  current = 8
  constructor(readonly model: Model) {
    this.cleanInstall(this.root, this.current, 0, '')
  }

  get target() {
    return {
      ...targets[this.model],
      strategy: 'Selector',
      protocol: 1,
      helper: '0.1.0',
    }
  }
  path(...names: string[]) {
    return join(this.root, ...names)
  }
  entries(patch: number): Entry[] {
    return [
      {
        path: 'build.json',
        mode: 0o600,
        text: JSON.stringify({ version: version(patch), target: this.target }),
      },
      { path: 'editor', mode: 0o700, text: `editor fixture ${patch}` },
      { path: 'helper', mode: 0o700, text: `helper fixture ${patch}` },
      { path: 'NOTICE', mode: 0o600, text: `notice ${patch}` },
    ].map((entry) => ({ ...entry, kind: 'file' }))
  }
  build(patch: number, entries = this.entries(patch)): Build {
    return { version: version(patch), tree: entries.map((entry) => hash(entry.text)) }
  }
  cleanInstall(root: string, patch: number, revision: number, digest: string) {
    const dir = join(root, slot(patch))
    mkdir(dir)
    for (const entry of this.entries(patch)) write(join(dir, entry.path), entry.text, entry.mode)
    write(join(root, 'current'), slot(patch))
    const installation = JSON.stringify({
      schema: 'irodori-disposable-install-v1',
      installation: 'managed-test',
      profile: 'private-test',
      target: this.target,
      metadata_key: publicKey(metadataPin),
      archive_key: publicKey(packageKey.publicKey),
    })
    write(join(root, 'fixture.json'), installation)
    write(join(root, 'fixture.lock'), '')
    const record = JSON.stringify({
      version: 1,
      owner: hash(installation),
      current: this.build(patch),
      revision,
      digest,
      pending: null,
    })
    write(join(root, 'journal'), `IRODORI1\n${hash(record)}\n${record}`)
    for (const file of protectedFiles) {
      mkdir(dirname(join(root, file)))
      write(join(root, file), `protected:${file}`)
    }
    this.os({}, root, patch)
  }
  protected() {
    for (const name of protectedFiles) expect(read(this.path(name))).toBe(`protected:${name}`)
  }
  os(change: Changes = {}, root = this.root, patch = this.current) {
    write(
      join(root, 'os.json'),
      JSON.stringify({
        now,
        free: 1024 * 1024,
        original: { Live: { handle: 100 + patch, version: version(patch) } },
        busy: [],
        launch: 'Started',
        ...change,
      }),
    )
  }
  exited(change: Changes = {}) {
    this.os({ original: { Exited: 100 + this.current }, ...change })
  }
  phase() {
    const [magic, checksum, record] = read(this.path('journal')).split('\n')
    expect(magic).toBe('IRODORI1')
    expect(checksum).toBe(hash(record))
    return JSON.parse(record).pending?.phase
  }
  checkTree(patch: number, active = true) {
    const dir = slot(patch)
    const current = read(this.path('current'))
    if (active) expect(current).toBe(dir)
    else expect(current).not.toBe(dir)
    for (const { path, text } of this.entries(patch)) expect(read(this.path(dir, path))).toBe(text)
  }
  noStaging(patch = this.current + 1) {
    expect(existsSync(this.path('pending.fixture'))).toBe(false)
    expect(existsSync(this.path(slot(patch)))).toBe(false)
    expect(this.phase()).toBeUndefined()
    this.checkTree(this.current)
  }
  offer({
    patch = this.current + 1,
    revision = patch,
    metadata = {},
    archive = {},
    entries = this.entries(patch),
    badKey = '',
  }: {
    patch?: number
    revision?: number
    metadata?: Changes
    archive?: Changes
    entries?: Entry[]
    badKey?: string
  } = {}) {
    const bytes = Buffer.from(JSON.stringify(entries))
    const to = this.build(patch, entries)
    const payload = Buffer.from(
      JSON.stringify({
        schema: 'irodori-fixture-install-v2',
        revision,
        issued: now - 1000,
        expires,
        installation: 'managed-test',
        target: this.target,
        from: this.build(this.current),
        to,
        archive: {
          name: `Irodori-${slot(patch)}.fixture`,
          size: bytes.length,
          sha256: hash(bytes),
          signature: sign(
            null,
            bytes,
            (badKey === 'archive' ? otherKey : packageKey).privateKey,
          ).toString('hex'),
          files: entries.length,
          unpacked: entries.reduce((sum, e) => sum + Buffer.byteLength(e.text), 0),
          ...archive,
        },
        ...metadata,
      }),
    )
    const signed = signMetadata(payload, badKey === 'metadata')
    return { proof: signed.toString('hex'), offer: hash(signed), bytes, to, patch, revision }
  }
  start(operation: unknown, protocol = 1) {
    const child = session(this.root, operation, protocol)
    this.sessions.push(child)
    return child
  }
  async transfer(p = this.offer(), supersede?: string) {
    const s = this.start({ Stage: { proof: p.proof, supersede } })
    expect((await s.next('transfer')).offer).toBe(p.offer)
    return s
  }
  async stage(p = this.offer(), supersede?: string) {
    const s = await this.transfer(p, supersede)
    s.send({ Archive: p.bytes.toString('hex') })
    await s.done('ready')
    this.checkTree(this.current)
    this.checkTree(p.patch, false)
    return p
  }
  async arm(p = this.offer()) {
    const s = this.start({ Watch: { offer: p.offer } })
    const { ticket } = await s.next('armed')
    expect(ticket.offer).toBe(p.offer)
    return { ...s, ticket }
  }
  async drain(p = this.offer()) {
    const s = await this.arm(p)
    s.send(action(s.ticket))
    await s.next('drain')
    return s
  }
  async restart(change: Changes = {}, p = this.offer()) {
    const s = await this.drain(p)
    this.exited(change)
    s.send(saved(s.ticket))
    return s
  }
  async grant(p = this.offer()) {
    const s = await this.restart({}, p)
    const { ticket, build } = await s.next('starting')
    const launch = { ticket, build }
    expect(launch).toEqual({ ticket: s.ticket, build: p.to })
    this.checkTree(this.current, false)
    this.checkTree(p.patch)
    expect(this.phase()).toEqual({ Launching: ticket })
    this.exited({ busy: [build.version] })
    s.send(launch)
    const { grant } = await s.next('data-allowed')
    expect(this.phase()).toEqual({ Guarded: ticket })
    return { ...s, launch: { ...launch, grant } }
  }
  // Synthetic writes are outside the installation. Never open a real catalog.
  openData(patch: number) {
    const ticket = JSON.parse(read(this.path('data.guard')))
    expect(this.phase()).toEqual({ Guarded: ticket })
    for (const file of ['catalog-schema', 'folder-schema'])
      write(join(this.temp, file), String(patch))
    expect(read(this.path('profile/workspace'))).toBe('protected:profile/workspace')
    expect(read(this.path(slot(patch), 'helper'))).toBe(`helper fixture ${patch}`)
  }
  compareClean(p: ReturnType<Fixture['offer']>) {
    this.current = p.patch
    this.os()
    this.protected()
    const reference = join(this.temp, `clean-${p.patch}`)
    this.cleanInstall(reference, p.patch, p.revision, p.offer)
    const actual = inventory(this.root)
    const clean = inventory(reference)
    expect(actual.bytes).toBe(clean.bytes)
    expect(actual.files).toEqual(clean.files)
  }
}

export async function fixture(model: Model, run: (f: Fixture) => Promise<void>) {
  const f = new Fixture(model)
  try {
    await run(f)
  } finally {
    for (const s of f.sessions)
      if (s.child.exitCode === null && s.child.signalCode === null) s.child.kill()
    await Promise.allSettled(f.sessions.map((s) => s.closed))
    try {
      f.protected()
    } finally {
      rmSync(f.temp, { recursive: true, force: true })
    }
  }
}
